#include "features/consent/connect_consent_window.h"

#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <windows.h>

#include <algorithm>
#include <cmath>
#include <string_view>
#include <utility>

#include "application/window_presentation.h"
#include "virtualoff_ui.h"

namespace virtualoff {
namespace {

constexpr float kWidth = 440;
constexpr float kHeight = 276;

slint::SharedString Ui(std::string_view text) { return slint::SharedString(text); }

// Середина рабочей области основного монитора, в физических пикселях.
slint::PhysicalPosition CenterOnPrimary(HWND hwnd) {
  const HMONITOR monitor = MonitorFromPoint(POINT{0, 0}, MONITOR_DEFAULTTOPRIMARY);
  MONITORINFO info{};
  info.cbSize = sizeof(info);
  if (!monitor || !GetMonitorInfoW(monitor, &info)) return slint::PhysicalPosition({0, 0});
  const UINT dpi = hwnd ? GetDpiForWindow(hwnd) : 0;
  const float scale = dpi ? static_cast<float>(dpi) / USER_DEFAULT_SCREEN_DPI : 1.0f;
  const auto& work = info.rcWork;
  const int width = static_cast<int>(std::lround(kWidth * scale));
  const int height = static_cast<int>(std::lround(kHeight * scale));
  const int x = work.left + std::max(0, static_cast<int>(work.right - work.left) - width) / 2;
  const int y = work.top + std::max(0, static_cast<int>(work.bottom - work.top) - height) / 2;
  return slint::PhysicalPosition({x, y});
}

// Окно должно быть заметно: поверх всех окон и, по возможности, активно.
void BringToFront(HWND hwnd) {
  if (!hwnd) return;
  SetWindowPos(hwnd, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_SHOWWINDOW);
  if (!SetForegroundWindow(hwnd)) {
    // Windows может не отдать фокус чужому окну — тогда мигаем на панели задач.
    FLASHWINFO flash{};
    flash.cbSize = sizeof(flash);
    flash.hwnd = hwnd;
    flash.dwFlags = FLASHW_ALL | FLASHW_TIMERNOFG;
    FlashWindowEx(&flash);
  }
}

}  // namespace

struct ConnectConsentWindow::Impl {
  Answer answer;
  std::optional<slint::ComponentHandle<ui::ConnectConsentDialog>> dialog;
  std::string request_id;
  bool shown = false;

  void Close() {
    if (dialog) (*dialog)->hide();
    dialog.reset();
    request_id.clear();
    shown = false;
  }

  void Open(const std::string& id) {
    Close();
    request_id = id;
    dialog.emplace(ui::ConnectConsentDialog::create());
    auto& component = *dialog;
    // Копия id: окно могло смениться, пока событие стояло в очереди.
    const auto reply = [this, id](connect_consent::Decision decision) {
      if (request_id != id) return;
      if (answer) answer(id, decision);
      // Убираем окно сразу; объект закроет следующий Sync (здесь удалять нельзя).
      if (dialog) (*dialog)->hide();
    };
    component->on_allow_clicked([reply] { reply(connect_consent::Decision::allow); });
    component->on_deny_clicked([reply] { reply(connect_consent::Decision::deny); });
    component->window().on_close_requested([reply] {
      reply(connect_consent::Decision::deny);
      return slint::CloseRequestResponse::KeepWindowShown;
    });
    component->window().set_size(slint::LogicalSize({kWidth, kHeight}));
  }

  void Update(const connect_consent::View& view, bool english) {
    auto& component = *dialog;
    const auto text = connect_consent::Text(view, english);
    component->set_heading(Ui(text.title));
    component->set_lead(Ui(text.lead));
    component->set_engineer(Ui(text.engineer));
    component->set_tail(Ui(text.tail));
    component->set_hint(Ui(text.hint));
    component->set_countdown(Ui(text.countdown));
    component->set_allow_label(Ui(text.allow));
    component->set_deny_label(Ui(text.deny));
    component->set_progress(view.fraction);
  }

  void Present() {
    auto& window = (*dialog)->window();
    // Окно ОС создаётся на следующем шаге цикла событий; до этого не показываем.
    if (shown || !NativeWindowReady(window)) return;
    const HWND hwnd = window.win32_hwnd();
    window.set_position(CenterOnPrimary(hwnd));
    (*dialog)->show();
    BringToFront(hwnd);
    shown = true;
  }
};

ConnectConsentWindow::ConnectConsentWindow(Answer answer) : impl_(std::make_unique<Impl>()) {
  impl_->answer = std::move(answer);
}

ConnectConsentWindow::~ConnectConsentWindow() { impl_->Close(); }

void ConnectConsentWindow::Sync(const std::optional<connect_consent::View>& view, bool english) {
  if (!view) {
    if (impl_->dialog) impl_->Close();
    return;
  }
  if (!impl_->dialog || impl_->request_id != view->request.id) impl_->Open(view->request.id);
  impl_->Update(*view, english);
  impl_->Present();
}

}  // namespace virtualoff
