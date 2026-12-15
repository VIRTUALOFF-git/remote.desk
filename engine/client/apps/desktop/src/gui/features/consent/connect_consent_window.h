// VIRTUALOFF: окно «Разрешить / Отклонить» поверх всех окон в сеансе пользователя.

#ifndef _CONNECT_CONSENT_WINDOW_H_
#define _CONNECT_CONSENT_WINDOW_H_

#include <functional>
#include <memory>
#include <optional>
#include <string>

#include "runtime/connect_consent.h"

namespace virtualoff {

class ConnectConsentWindow {
 public:
  // Вызывается в потоке интерфейса при нажатии кнопки (или закрытии окна = отказ).
  using Answer = std::function<void(const std::string& request_id, connect_consent::Decision)>;

  explicit ConnectConsentWindow(Answer answer);
  ~ConnectConsentWindow();
  ConnectConsentWindow(const ConnectConsentWindow&) = delete;
  ConnectConsentWindow& operator=(const ConnectConsentWindow&) = delete;

  // Показывает, обновляет отсчёт или закрывает окно (nullopt).
  void Sync(const std::optional<connect_consent::View>& view, bool english);

 private:
  struct Impl;
  std::unique_ptr<Impl> impl_;
};

}  // namespace virtualoff

#endif
