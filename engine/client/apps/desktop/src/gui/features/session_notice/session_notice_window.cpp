#include "features/session_notice/session_notice_window.h"

#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <windows.h>
#include <dwmapi.h>

#include <algorithm>
#include <chrono>
#include <cmath>
#include <optional>
#include <string_view>
#include <utility>

#include "application/window_presentation.h"
#include "virtualoff_ui.h"

namespace virtualoff {
namespace {

using session_notice::Phase;

constexpr float kTopMargin = 12;
constexpr auto kRaiseInterval = std::chrono::seconds(2);
// DWMWA_WINDOW_CORNER_PREFERENCE = DWMWCP_ROUND (Windows 11; раньше — без скругления).
constexpr DWORD kCornerPreference = 33;
constexpr int kCornerRound = 2;

struct Size {
  float width, height;
  bool operator==(const Size&) const = default;
};
Size SizeOf(Phase phase) {
  return phase == Phase::compact ? Size{300, 36} : Size{480, 60};
}

int ModeOf(Phase phase) {
  switch (phase) {
    case Phase::compact: return 1;
    case Phase::confirm: return 2;
    case Phase::interrupted: return 3;
    default: return 0;
  }
}

slint::SharedString Ui(std::string_view text) { return slint::SharedString(text); }

float ScaleOf(HWND hwnd) {
  const UINT dpi = hwnd ? GetDpiForWindow(hwnd) : 0;
  return dpi ? static_cast<float>(dpi) / USER_DEFAULT_SCREEN_DPI : 1.0f;
}

RECT WorkArea(HMONITOR monitor) {
  MONITORINFO info{};
  info.cbSize = sizeof(info);
  if (monitor && GetMonitorInfoW(monitor, &info)) return info.rcWork;
  return RECT{0, 0, GetSystemMetrics(SM_CXSCREEN), GetSystemMetrics(SM_CYSCREEN)};
}

// Не даёт плашке уйти за край монитора: пользователь должен видеть её и кнопку.
slint::PhysicalPosition Clamp(int x, int y, int width, int height) {
  const POINT center{x + width / 2, y + height / 2};
  const RECT work = WorkArea(MonitorFromPoint(center, MONITOR_DEFAULTTONEAREST));
  const int right = std::max<int>(work.left, work.right - width);
  const int bottom = std::max<int>(work.top, work.bottom - height);
  return slint::PhysicalPosition({std::clamp<int>(x, work.left, right),
                                  std::clamp<int>(y, work.top, bottom)});
}

}  // namespace

struct SessionNoticeWindow::Impl {
  using Clock = std::chrono::steady_clock;
  Actions actions;
  std::optional<slint::ComponentHandle<ui::SessionNotice>> window;
  std::optional<Size> size;
  bool shown = false;
  Clock::time_point next_raise{};
  POINT drag_cursor{};
  slint::PhysicalPosition drag_origin{{0, 0}};

  void Close() {
    if (window) (*window)->hide();
    window.reset();
    size.reset();
    shown = false;
  }

  void Open() {
    window.emplace(ui::SessionNotice::create());
    auto& component = *window;
    component->on_toggle([this] { actions.toggle(); });
    component->on_ask([this] { actions.ask(); });
    component->on_cancel([this] { actions.cancel(); });
    component->on_confirm([this] { actions.confirm(); });
    component->on_drag_started([this] {
      GetCursorPos(&drag_cursor);
      drag_origin = (*window)->window().position();
    });
    component->on_dragged([this] { Drag(); });
    component->window().on_close_requested(
        [] { return slint::CloseRequestResponse::KeepWindowShown; });
  }

  void Drag() {
    POINT cursor{};
    if (!window || !size || !GetCursorPos(&cursor)) return;
    auto& native = (*window)->window();
    const float scale = ScaleOf(native.win32_hwnd());
    native.set_position(Clamp(drag_origin.x + cursor.x - drag_cursor.x,
                              drag_origin.y + cursor.y - drag_cursor.y,
                              static_cast<int>(std::lround(size->width * scale)),
                              static_cast<int>(std::lround(size->height * scale))));
  }

  void Fill(const session_notice::View& view, bool english) {
    auto& component = *window;
    const auto text = session_notice::Text(view, english);
    component->set_mode(ModeOf(view.phase));
    component->set_heading(Ui(text.heading));
    component->set_detail(Ui(text.detail));
    component->set_interrupt_label(Ui(text.interrupt));
    component->set_confirm_label(Ui(text.confirm));
    component->set_cancel_label(Ui(text.cancel));
    component->set_collapse_label(Ui(english ? "Collapse" : "Свернуть"));
    component->set_expand_label(Ui(english ? "Expand" : "Развернуть"));
  }

  // Меняет размер, сохраняя середину верхнего края на месте.
  void Resize(Size next) {
    if (size == next) return;
    auto& native = (*window)->window();
    const HWND hwnd = native.win32_hwnd();
    const float scale = ScaleOf(hwnd);
    const int width = static_cast<int>(std::lround(next.width * scale));
    const int height = static_cast<int>(std::lround(next.height * scale));
    native.set_size(slint::LogicalSize({next.width, next.height}));
    if (shown && size) {
      const auto at = native.position();
      const int old_width = static_cast<int>(std::lround(size->width * scale));
      native.set_position(Clamp(at.x + (old_width - width) / 2, at.y, width, height));
    }
    size = next;
  }

  // Монитор отключили или сменили разрешение — возвращаем плашку на видимое место.
  void KeepOnScreen(HWND hwnd) {
    RECT rect{};
    if (!GetWindowRect(hwnd, &rect)) return;
    const auto target = Clamp(rect.left, rect.top, rect.right - rect.left, rect.bottom - rect.top);
    if (target.x != rect.left || target.y != rect.top) (*window)->window().set_position(target);
  }

  void Raise(HWND hwnd) {
    SetWindowPos(hwnd, HWND_TOPMOST, 0, 0, 0, 0,
                 SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
    next_raise = Clock::now() + kRaiseInterval;
  }

  // Без кнопки на панели задач и без перехвата фокуса у того, с чем работает пользователь.
  void Configure(HWND hwnd) {
    if (!hwnd) return;
    SetWindowLongPtr(hwnd, GWL_EXSTYLE,
        (GetWindowLongPtr(hwnd, GWL_EXSTYLE) | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE) &
            ~static_cast<LONG_PTR>(WS_EX_APPWINDOW));
    SetWindowPos(hwnd, HWND_TOPMOST, 0, 0, 0, 0,
                 SWP_NOMOVE | SWP_NOSIZE | SWP_FRAMECHANGED | SWP_NOACTIVATE);
    DwmSetWindowAttribute(hwnd, kCornerPreference, &kCornerRound, sizeof(kCornerRound));
  }

  void Present() {
    auto& native = (*window)->window();
    // Окно ОС создаётся на следующем шаге цикла событий; до этого не показываем.
    if (!NativeWindowReady(native)) return;
    const HWND hwnd = native.win32_hwnd();
    if (shown) {
      // Другие окна «поверх всех» могли закрыть плашку.
      if (Clock::now() >= next_raise) {
        KeepOnScreen(hwnd);
        Raise(hwnd);
      }
      return;
    }
    const float scale = ScaleOf(hwnd);
    const RECT work = WorkArea(MonitorFromPoint(POINT{0, 0}, MONITOR_DEFAULTTOPRIMARY));
    const int width = static_cast<int>(std::lround(size->width * scale));
    native.set_position(slint::PhysicalPosition(
        {static_cast<int>(work.left + (work.right - work.left - width) / 2),
         static_cast<int>(work.top + std::lround(kTopMargin * scale))}));
    Configure(hwnd);
    (*window)->show();
    Configure(hwnd);
    next_raise = Clock::now() + kRaiseInterval;
    shown = true;
  }
};

SessionNoticeWindow::SessionNoticeWindow(Actions actions) : impl_(std::make_unique<Impl>()) {
  impl_->actions = std::move(actions);
}

SessionNoticeWindow::~SessionNoticeWindow() { impl_->Close(); }

void SessionNoticeWindow::Sync(const session_notice::View& view, bool english) {
  if (view.phase == Phase::hidden) {
    if (impl_->window) impl_->Close();
    return;
  }
  if (!impl_->window) impl_->Open();
  impl_->Fill(view, english);
  impl_->Resize(SizeOf(view.phase));
  impl_->Present();
}

}  // namespace virtualoff
