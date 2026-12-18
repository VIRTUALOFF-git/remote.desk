#include "features/one_time/one_time_program.h"

#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <windows.h>

#include <chrono>
#include <exception>
#include <future>
#include <optional>
#include <string>
#include <utility>

#include "application/window_presentation.h"
#include "features/one_time/one_time_code.h"
#include "features/one_time/one_time_redeem.h"
#include "platform.h"
#include "rd_log.h"
#include "virtualoff_ui.h"

namespace virtualoff {
namespace {

slint::SharedString Ui(std::string_view text) { return slint::SharedString(text); }

int ToneIndex(one_time::Tone tone) {
  switch (tone) {
    case one_time::Tone::success: return 1;
    case one_time::Tone::error: return 2;
    case one_time::Tone::neutral: break;
  }
  return 0;
}

void BringToFront(HWND hwnd) {
  if (!hwnd) return;
  ShowWindow(hwnd, IsIconic(hwnd) ? SW_RESTORE : SW_SHOW);
  SetForegroundWindow(hwnd);
}

}  // namespace

struct OneTimeProgram::Impl {
  Hooks hooks;
  slint::ComponentHandle<ui::OneTimeCodeDialog> dialog = ui::OneTimeCodeDialog::create();
  const bool has_service = one_time::RedeemEndpoint(one_time::ServiceUrl()).has_value();
  std::string engine_id;
  std::string hostname = GetHostName();
  std::future<one_time::HttpReply> pending;
  std::optional<one_time::Message> result;
  bool want_visible = false;
  bool activate = false;

  void Bind() {
    dialog->on_normalize_code([](slint::SharedString value) {
      return Ui(one_time::NormalizeCodeInput(std::string_view(value)));
    });
    // Клиент меняет код — старый итог больше не относится к полю.
    dialog->on_code_edited([this] {
      if (!pending.valid()) result.reset();
    });
    dialog->on_submit([this] { Submit(); });
    dialog->window().on_close_requested([this] {
      want_visible = false;
      if (hooks.close) hooks.close();
      return slint::CloseRequestResponse::HideWindow;
    });
  }

  one_time::Readiness CurrentReadiness() const {
    if (!has_service) return one_time::Readiness::no_service;
    if (pending.valid()) return one_time::Readiness::sending;
    if (!one_time::IsEngineId(engine_id)) return one_time::Readiness::waiting_id;
    return one_time::Readiness::ready;
  }

  std::string Code() {
    return one_time::NormalizeCodeInput(std::string_view(dialog->get_code()));
  }

  void Submit() {
    const auto code = Code();
    if (CurrentReadiness() != one_time::Readiness::ready || !one_time::IsCompleteCode(code)) return;
    const auto body = one_time::BuildRedeemBody(code, engine_id, hostname);
    const auto proxy = hooks.proxy ? hooks.proxy() : HttpProxyRoute{};
    result.reset();
    try {
      // Сеть — не в потоке интерфейса; итог забирает Poll на следующих тактах.
      pending = std::async(std::launch::async,
                           [body, proxy] { return one_time::PostRedeem(body, proxy); });
      LOG_INFO("One-time code: sending the code to the service");
    } catch (const std::exception& error) {
      LOG_WARN("One-time code: could not start the request: {}", error.what());
      result = one_time::Describe(one_time::RedeemResult{});
    }
  }

  void Poll() {
    using namespace std::chrono_literals;
    if (!pending.valid() || pending.wait_for(0ms) != std::future_status::ready) return;
    one_time::HttpReply reply;
    try {
      reply = pending.get();
    } catch (const std::exception& error) {
      LOG_WARN("One-time code: request failed: {}", error.what());
    } catch (...) {
      LOG_WARN("One-time code: request failed with an unknown error");
    }
    pending = {};
    const auto parsed = one_time::ParseRedeemResponse(reply.status, reply.body);
    LOG_INFO("One-time code: service answered HTTP {}, outcome {}", reply.status,
             static_cast<int>(parsed.outcome));
    result = one_time::Describe(parsed);
  }

  void Render() {
    const auto readiness = CurrentReadiness();
    const bool show_result = result && readiness != one_time::Readiness::no_service &&
                             readiness != one_time::Readiness::sending;
    const auto message = show_result ? *result : one_time::Hint(readiness);
    dialog->set_tone(ToneIndex(message.tone));
    dialog->set_lead(Ui(message.lead));
    dialog->set_name(Ui(message.name));
    dialog->set_tail(Ui(message.tail));
    dialog->set_busy(readiness == one_time::Readiness::sending);
    dialog->set_can_submit(readiness == one_time::Readiness::ready &&
                           one_time::IsCompleteCode(Code()));
    dialog->set_footer(Ui(one_time::ComputerIdLine(engine_id)));
  }

  void Present() {
    if (!want_visible || !activate) return;
    dialog->show();
    // Окно ОС появляется на следующем шаге цикла событий: выводим вперёд,
    // когда оно готово (повтор на следующих тактах).
    auto& window = dialog->window();
    if (!NativeWindowReady(window)) return;
    BringToFront(window.win32_hwnd());
    activate = false;
  }
};

OneTimeProgram::OneTimeProgram(Hooks hooks) : impl_(std::make_unique<Impl>()) {
  impl_->hooks = std::move(hooks);
  impl_->Bind();
  impl_->Render();
  if (!impl_->has_service) {
    LOG_ERROR("One-time program was built without VIRTUALOFF_SERVICE_URL");
  }
}

OneTimeProgram::~OneTimeProgram() {
  impl_->dialog->hide();
  // Запрос ограничен таймаутами HTTP-клиента; ждём его, а не бросаем поток.
  if (impl_->pending.valid()) impl_->pending.wait();
}

void OneTimeProgram::Show() {
  impl_->want_visible = true;
  impl_->activate = true;
  impl_->Present();
}

void OneTimeProgram::Tick(std::string_view engine_id) {
  impl_->engine_id = std::string(engine_id);
  impl_->Poll();
  impl_->Render();
  impl_->Present();
}

}  // namespace virtualoff
