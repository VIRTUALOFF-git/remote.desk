// VIRTUALOFF: приём запроса согласия от сервера соединения и отправка ответа.
// Окно показывает GuiApplication (программа в сеансе пользователя); служба
// Windows только пересылает запрос этой программе или сразу отказывает.

#include <chrono>
#include <string>

#include "rd_log.h"
#include "runtime/gui_runtime.h"
#include "screen_lock.h"

namespace virtualoff {

void GuiRuntime::ReplyConnectConsent(const std::string& request_id,
                                     connect_consent::Decision decision) {
  const auto wire = connect_consent::ReplyWire(request_id, decision);
  const char* answer = decision == connect_consent::Decision::allow ? "allow" : "deny";
  if (SendRegistrationMessage(wire.data(), wire.size()) != 0) {
    LOG_WARN("Connect consent {}: could not send answer '{}'", request_id, answer);
    return;
  }
  LOG_INFO("Connect consent {}: answered '{}'", request_id, answer);
}

void GuiRuntime::ReceiveConnectConsent(const nlohmann::json& message) {
#ifdef _WIN32
  using connect_consent::Action;
  using connect_consent::Decision;
  const auto parsed = connect_consent::Parse(message);
  if (!parsed) {
    LOG_WARN("Ignored malformed connect consent message");
    return;
  }
  const auto& id = parsed->request.id;
  if (unattended_host_) {
    // Служба работает от имени системы и окон не показывает. Окно показывает
    // программа в сеансе вошедшего пользователя, если она подключена к службе.
    if (local_gui_ready_ && local_host_ &&
        local_host_->Send({{"op", "signal"}, {"message", message.dump()}}))
      return;
    if (parsed->action == Action::request) {
      LOG_WARN("Connect consent {}: no signed-in user to ask (logon screen), denying", id);
      ReplyConnectConsent(id, Decision::deny);
    }
    return;
  }
  if (parsed->action == Action::cancel) {
    if (connect_consent_.Cancel(id)) LOG_INFO("Connect consent {}: cancelled by server", id);
    return;
  }
  if (QueryScreenLock() == ScreenLockState::locked) {
    // Экран заблокирован: окно никто не увидит. Запоминаем id, чтобы повтор
    // запроса не открыл окно позже, и сразу отказываем.
    connect_consent_.Cancel(id);
    LOG_WARN("Connect consent {}: screen is locked, nobody to ask, denying", id);
    ReplyConnectConsent(id, Decision::deny);
    return;
  }
  using Offer = connect_consent::Queue::OfferResult;
  switch (connect_consent_.Offer(parsed->request, connect_consent::Queue::Clock::now())) {
    case Offer::accepted:
      LOG_INFO("Connect consent {}: asking the user", id);
      break;
    case Offer::duplicate:
      break;
    case Offer::full:
      LOG_WARN("Connect consent {}: too many pending requests, denying", id);
      ReplyConnectConsent(id, Decision::deny);
      break;
  }
#else
  // Mac и Linux пока не сообщают `connect_consent`, сервер им запрос не шлёт.
  (void)message;
#endif
}

}  // namespace virtualoff
