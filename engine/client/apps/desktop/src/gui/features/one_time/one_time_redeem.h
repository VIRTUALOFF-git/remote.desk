// VIRTUALOFF: запрос POST <сервис>/api/quick-codes/redeem разовой программы.
// Блокирующий — вызывать только вне потока интерфейса.

#ifndef _ONE_TIME_REDEEM_H_
#define _ONE_TIME_REDEEM_H_

#include <string>
#include <string_view>

#include "network/https_proxy.h"

namespace virtualoff {
namespace one_time {

// Адрес сервиса, зашитый при сборке (опция xmake VIRTUALOFF_SERVICE_URL).
// Пустая строка — программа собрана без адреса.
std::string_view ServiceUrl();

struct HttpReply {
  int status = 0;  // 0 — запрос не дошёл до сервиса.
  std::string body;
};

// Отправляет готовое тело (BuildRedeemBody). Прокси программы учитывается
// так же, как при проверке обновлений: включён — идём через него.
HttpReply PostRedeem(const std::string& body, const HttpProxyRoute& proxy);

}  // namespace one_time
}  // namespace virtualoff

#endif
