#include "annotation_overlay.h"

#ifdef _WIN32
#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <windows.h>

#include <algorithm>
#include <atomic>
#include <cmath>
#include <condition_variable>
#include <cstdint>
#include <deque>
#include <iterator>
#include <mutex>
#include <thread>
#include <utility>
#include <vector>
#endif

namespace virtualoff {

#ifdef _WIN32
namespace {

// Цвет-«дырка»: пиксели этого цвета прозрачны (LWA_COLORKEY).
constexpr COLORREF kKeyColor = RGB(1, 2, 3);
constexpr UINT kWakeMessage = WM_APP + 41;
// Ограничения памяти: старые линии вытесняются, очередь команд не растёт без конца.
constexpr std::size_t kMaxTotalPoints = 20000;
constexpr std::size_t kMaxStrokePoints = 5000;
constexpr std::size_t kMaxQueuedCommands = 512;
constexpr wchar_t kWindowClass[] = L"VirtualoffAnnotationOverlay";
// Толщина в сообщении — для экрана высотой 1080 точек; на больших экранах линия толще.
constexpr double kReferenceHeight = 1080.0;

struct Stroke {
  uint32_t id = 0;
  COLORREF color = 0;
  int width = 1;
  std::vector<POINT> points;
};

struct Command {
  bool clear = false;
  AnnotationMessage stroke;
  AnnotationScreenRect screen;
};

bool SameScreen(const AnnotationScreenRect& a, const AnnotationScreenRect& b) {
  return a.left == b.left && a.top == b.top && a.width == b.width && a.height == b.height;
}

COLORREF ToColorRef(uint32_t rgb) {
  const COLORREF color = RGB((rgb >> 16) & 0xFF, (rgb >> 8) & 0xFF, rgb & 0xFF);
  return color == kKeyColor ? RGB(0, 2, 3) : color;
}

// Окно должно жить в тех же физических пикселях, что и координаты мониторов.
void UsePerMonitorDpi() {
  using SetContextFn = HANDLE(WINAPI*)(HANDLE);
  HMODULE user32 = GetModuleHandleW(L"user32.dll");
  if (!user32) return;
  const auto set_context = reinterpret_cast<SetContextFn>(
      reinterpret_cast<void*>(GetProcAddress(user32, "SetThreadDpiAwarenessContext")));
  // DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2 == (HANDLE)-4.
  if (set_context) set_context(reinterpret_cast<HANDLE>(static_cast<intptr_t>(-4)));
}

class WinAnnotationOverlay final : public AnnotationOverlay {
 public:
  WinAnnotationOverlay() : thread_([this] { Run(); }) {
    std::unique_lock lock(mutex_);
    ready_.wait(lock, [this] { return started_; });
  }

  ~WinAnnotationOverlay() override {
    {
      std::lock_guard lock(mutex_);
      stopping_ = true;
    }
    Wake();
    if (thread_.joinable()) thread_.join();
  }

  bool Ready() {
    std::lock_guard lock(mutex_);
    return hwnd_ != nullptr;
  }

  void AddStroke(const AnnotationMessage& stroke, const AnnotationScreenRect& screen) override {
    if (screen.width <= 0 || screen.height <= 0 || stroke.points.empty()) return;
    Push(Command{false, stroke, screen});
  }

  void Clear() override { Push(Command{true, {}, {}}); }

 private:
  void Push(Command command) {
    {
      std::lock_guard lock(mutex_);
      if (commands_.size() >= kMaxQueuedCommands) commands_.pop_front();
      commands_.push_back(std::move(command));
    }
    Wake();
  }

  void Wake() {
    const DWORD id = thread_id_.load();
    if (id != 0) PostThreadMessageW(id, kWakeMessage, 0, 0);
  }

  void Run() {
    MSG msg;
    // Очередь сообщений потока должна существовать до первого PostThreadMessage.
    PeekMessageW(&msg, nullptr, WM_USER, WM_USER, PM_NOREMOVE);
    thread_id_.store(GetCurrentThreadId());
    UsePerMonitorDpi();
    HWND hwnd = CreateOverlayWindow();
    {
      std::lock_guard lock(mutex_);
      hwnd_ = hwnd;
      started_ = true;
    }
    ready_.notify_all();
    if (!hwnd) {
      thread_id_.store(0);
      return;
    }
    while (GetMessageW(&msg, nullptr, 0, 0) > 0) {
      if (msg.hwnd == nullptr && msg.message == kWakeMessage) {
        if (!Drain(hwnd)) break;
        continue;
      }
      TranslateMessage(&msg);
      DispatchMessageW(&msg);
    }
    DestroyWindow(hwnd);
    thread_id_.store(0);
    std::lock_guard lock(mutex_);
    hwnd_ = nullptr;
  }

  HWND CreateOverlayWindow() {
    HINSTANCE instance = GetModuleHandleW(nullptr);
    WNDCLASSEXW window_class{};
    window_class.cbSize = sizeof(window_class);
    window_class.lpfnWndProc = &WinAnnotationOverlay::WindowProc;
    window_class.hInstance = instance;
    window_class.lpszClassName = kWindowClass;
    if (!RegisterClassExW(&window_class) && GetLastError() != ERROR_CLASS_ALREADY_EXISTS)
      return nullptr;
    HWND hwnd = CreateWindowExW(
        WS_EX_LAYERED | WS_EX_TRANSPARENT | WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE,
        kWindowClass, L"", WS_POPUP, 0, 0, 1, 1, nullptr, nullptr, instance, this);
    if (hwnd) SetLayeredWindowAttributes(hwnd, kKeyColor, 0, LWA_COLORKEY);
    return hwnd;
  }

  // false — пора останавливаться.
  bool Drain(HWND hwnd) {
    std::deque<Command> commands;
    {
      std::lock_guard lock(mutex_);
      if (stopping_) return false;
      commands.swap(commands_);
    }
    bool changed = false;
    for (auto& command : commands) {
      if (command.clear) {
        strokes_.clear();
        visible_ = false;
        ShowWindow(hwnd, SW_HIDE);
        continue;
      }
      if (!visible_ || !SameScreen(screen_, command.screen)) {
        if (!SameScreen(screen_, command.screen)) strokes_.clear();
        screen_ = command.screen;
        visible_ = true;
        SetWindowPos(hwnd, HWND_TOPMOST, screen_.left, screen_.top, screen_.width,
                     screen_.height, SWP_NOACTIVATE | SWP_SHOWWINDOW);
      }
      Append(command.stroke);
      changed = true;
    }
    if (changed) InvalidateRect(hwnd, nullptr, FALSE);
    return true;
  }

  void Append(const AnnotationMessage& message) {
    auto found = std::find_if(strokes_.begin(), strokes_.end(),
                              [&](const Stroke& s) { return s.id == message.id; });
    if (found == strokes_.end()) {
      Stroke stroke;
      stroke.id = message.id;
      stroke.color = ToColorRef(message.color);
      stroke.width = std::max(1, static_cast<int>(std::lround(
                                     message.width * screen_.height / kReferenceHeight)));
      strokes_.push_back(std::move(stroke));
      found = std::prev(strokes_.end());
    }
    for (const auto& point : message.points) {
      if (found->points.size() >= kMaxStrokePoints) break;  // одна линия не растёт без предела
      found->points.push_back(
          POINT{static_cast<LONG>(std::lround(point.x * (screen_.width - 1))),
                static_cast<LONG>(std::lround(point.y * (screen_.height - 1)))});
    }
    std::size_t total = 0;
    for (const auto& stroke : strokes_) total += stroke.points.size();
    while (total > kMaxTotalPoints && strokes_.size() > 1) {
      total -= strokes_.front().points.size();
      strokes_.pop_front();
    }
  }

  void Paint(HWND hwnd) {
    PAINTSTRUCT paint;
    HDC target = BeginPaint(hwnd, &paint);
    RECT client;
    GetClientRect(hwnd, &client);
    const int width = client.right - client.left;
    const int height = client.bottom - client.top;
    HDC buffer = CreateCompatibleDC(target);
    HBITMAP bitmap = CreateCompatibleBitmap(target, std::max(1, width), std::max(1, height));
    HGDIOBJ old_bitmap = SelectObject(buffer, bitmap);
    HBRUSH key = CreateSolidBrush(kKeyColor);
    FillRect(buffer, &client, key);
    DeleteObject(key);
    for (const auto& stroke : strokes_) {
      if (stroke.points.empty()) continue;
      LOGBRUSH brush{BS_SOLID, stroke.color, 0};
      HPEN pen = ExtCreatePen(PS_GEOMETRIC | PS_SOLID | PS_ENDCAP_ROUND | PS_JOIN_ROUND,
                              static_cast<DWORD>(stroke.width), &brush, 0, nullptr);
      HGDIOBJ old_pen = SelectObject(buffer, pen);
      if (stroke.points.size() == 1) {
        const POINT dot[2] = {stroke.points[0], stroke.points[0]};
        Polyline(buffer, dot, 2);
      } else {
        Polyline(buffer, stroke.points.data(), static_cast<int>(stroke.points.size()));
      }
      SelectObject(buffer, old_pen);
      DeleteObject(pen);
    }
    BitBlt(target, 0, 0, width, height, buffer, 0, 0, SRCCOPY);
    SelectObject(buffer, old_bitmap);
    DeleteObject(bitmap);
    DeleteDC(buffer);
    EndPaint(hwnd, &paint);
  }

  static LRESULT CALLBACK WindowProc(HWND hwnd, UINT message, WPARAM wparam, LPARAM lparam) {
    if (message == WM_NCCREATE) {
      const auto* create = reinterpret_cast<CREATESTRUCTW*>(lparam);
      SetWindowLongPtrW(hwnd, GWLP_USERDATA, reinterpret_cast<LONG_PTR>(create->lpCreateParams));
    }
    auto* self = reinterpret_cast<WinAnnotationOverlay*>(GetWindowLongPtrW(hwnd, GWLP_USERDATA));
    switch (message) {
      case WM_NCHITTEST:
        return HTTRANSPARENT;  // клики проходят к окнам клиента
      case WM_MOUSEACTIVATE:
        return MA_NOACTIVATE;
      case WM_ERASEBKGND:
        return 1;
      case WM_PAINT:
        if (self) {
          self->Paint(hwnd);
          return 0;
        }
        break;
      default:
        break;
    }
    return DefWindowProcW(hwnd, message, wparam, lparam);
  }

  std::mutex mutex_;
  std::condition_variable ready_;
  bool started_ = false;
  bool stopping_ = false;
  HWND hwnd_ = nullptr;
  std::deque<Command> commands_;
  std::atomic<DWORD> thread_id_{0};
  // Только поток окна:
  std::deque<Stroke> strokes_;
  AnnotationScreenRect screen_;
  bool visible_ = false;
  std::thread thread_;  // последним: стартует, когда остальные поля готовы
};

}  // namespace

std::unique_ptr<AnnotationOverlay> AnnotationOverlay::Create() {
  auto overlay = std::make_unique<WinAnnotationOverlay>();
  if (!overlay->Ready()) return nullptr;
  return overlay;
}

#else

std::unique_ptr<AnnotationOverlay> AnnotationOverlay::Create() { return nullptr; }

#endif

}  // namespace virtualoff
