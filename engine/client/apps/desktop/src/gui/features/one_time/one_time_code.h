// VIRTUALOFF: разовая программа по коду (docs/specs/2026-12-17-one-time-program.md).
// Здесь только логика без окон и сети: проверка ввода, тело запроса
// POST /api/quick-codes/redeem и разбор ответа в текст для пользователя.

#ifndef _ONE_TIME_CODE_H_
#define _ONE_TIME_CODE_H_

#include <cstddef>
#include <optional>
#include <string>
#include <string_view>

namespace virtualoff {
namespace one_time {

inline constexpr std::size_t kCodeLength = 6;
inline constexpr std::size_t kMaxEngineIdLength = 64;
inline constexpr std::size_t kMaxHostnameChars = 64;
inline constexpr std::size_t kMaxEngineerChars = 64;
inline constexpr char kRedeemPath[] = "/api/quick-codes/redeem";

// Оставляет только цифры ASCII, не больше шести.
std::string NormalizeCodeInput(std::string_view raw);
// Ровно шесть цифр.
bool IsCompleteCode(std::string_view code);
// ID ядра: 1–64 цифры.
bool IsEngineId(std::string_view id);

// Тело запроса: {"code","engineId","hostname"}. Имя ПК очищается от
// управляющих символов и обрезается до 64 символов; экранирование — JSON.
std::string BuildRedeemBody(std::string_view code, std::string_view engine_id,
                            std::string_view hostname);

// Адрес сервиса, разобранный для HTTP-клиента: origin = "https://host[:port]",
// path = префикс пути без завершающего "/" + kRedeemPath.
struct Endpoint {
  std::string origin;
  std::string path;
};
// nullopt — адрес пустой или не https://.
std::optional<Endpoint> RedeemEndpoint(std::string_view service_url);

enum class Outcome { accepted, wrong_code, too_many_attempts, bad_code, no_connection };
struct RedeemResult {
  Outcome outcome = Outcome::no_connection;
  std::string engineer;  // Только для accepted; уже очищено и обрезано.
};
// status 0 — запрос не дошёл (нет сети, TLS, таймаут).
RedeemResult ParseRedeemResponse(int status, std::string_view body);

enum class Tone { neutral, success, error };
// Текст для окна. При успехе имя инженера — отдельной строкой (жирным).
struct Message {
  Tone tone = Tone::neutral;
  std::string lead;
  std::string name;
  std::string tail;
  std::string Full() const;
};
Message Describe(const RedeemResult& result);

// Подсказка до отправки кода (кнопка в это время неактивна).
enum class Readiness { no_service, waiting_id, ready, sending };
Message Hint(Readiness readiness);

// Строка под кнопкой: «ID этого компьютера: 123 456 789»; пусто, если ID нет.
std::string ComputerIdLine(std::string_view engine_id);

}  // namespace one_time
}  // namespace virtualoff

#endif
