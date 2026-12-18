#include "features/one_time/one_time_code.h"

#include <algorithm>
#include <utility>

#include <nlohmann/json.hpp>

#include "runtime/connect_consent.h"

namespace virtualoff {
namespace one_time {
namespace {

constexpr int kHttpOk = 200;
constexpr int kHttpBadRequest = 400;
constexpr int kHttpNotFound = 404;
constexpr int kHttpTooManyRequests = 429;
constexpr char kHttpsScheme[] = "https://";

bool IsDigit(char c) { return c >= '0' && c <= '9'; }

bool IsAlnum(char c) {
  return IsDigit(c) || (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z');
}

bool IsAuthorityChar(char c) {
  return IsAlnum(c) || c == '.' || c == '-' || c == ':' || c == '[' || c == ']';
}

bool IsPathChar(char c) {
  return IsAlnum(c) || c == '/' || c == '.' || c == '-' || c == '_' || c == '~';
}

std::string_view Trim(std::string_view text) {
  const auto space = [](char c) { return c == ' ' || c == '\t' || c == '\r' || c == '\n'; };
  while (!text.empty() && space(text.front())) text.remove_prefix(1);
  while (!text.empty() && space(text.back())) text.remove_suffix(1);
  return text;
}

Message Plain(Tone tone, std::string text) {
  Message message;
  message.tone = tone;
  message.lead = std::move(text);
  return message;
}

}  // namespace

std::string NormalizeCodeInput(std::string_view raw) {
  std::string code;
  for (const char c : raw) {
    if (!IsDigit(c)) continue;
    code.push_back(c);
    if (code.size() == kCodeLength) break;
  }
  return code;
}

bool IsCompleteCode(std::string_view code) {
  return code.size() == kCodeLength && std::all_of(code.begin(), code.end(), IsDigit);
}

bool IsEngineId(std::string_view id) {
  return !id.empty() && id.size() <= kMaxEngineIdLength &&
         std::all_of(id.begin(), id.end(), IsDigit);
}

std::string BuildRedeemBody(std::string_view code, std::string_view engine_id,
                            std::string_view hostname) {
  const nlohmann::json body{
      {"code", std::string(code)},
      {"engineId", std::string(engine_id)},
      {"hostname", connect_consent::SanitizeName(hostname, kMaxHostnameChars)}};
  // replace: неверный UTF-8 не роняет программу (SanitizeName его уже убрал).
  return body.dump(-1, ' ', false, nlohmann::json::error_handler_t::replace);
}

std::optional<Endpoint> RedeemEndpoint(std::string_view service_url) {
  const auto url = Trim(service_url);
  const std::string_view scheme(kHttpsScheme);
  if (url.size() <= scheme.size() || url.substr(0, scheme.size()) != scheme) return std::nullopt;
  const auto rest = url.substr(scheme.size());
  const auto slash = rest.find('/');
  const auto authority = rest.substr(0, slash);
  auto prefix = slash == std::string_view::npos ? std::string_view{} : rest.substr(slash);
  if (authority.empty() || !std::all_of(authority.begin(), authority.end(), IsAuthorityChar) ||
      !std::all_of(prefix.begin(), prefix.end(), IsPathChar)) {
    return std::nullopt;
  }
  while (!prefix.empty() && prefix.back() == '/') prefix.remove_suffix(1);
  Endpoint endpoint;
  endpoint.origin = std::string(scheme) + std::string(authority);
  endpoint.path = std::string(prefix) + kRedeemPath;
  return endpoint;
}

RedeemResult ParseRedeemResponse(int status, std::string_view body) {
  RedeemResult result;
  switch (status) {
    case kHttpNotFound:
      result.outcome = Outcome::wrong_code;
      return result;
    case kHttpTooManyRequests:
      result.outcome = Outcome::too_many_attempts;
      return result;
    case kHttpBadRequest:
      result.outcome = Outcome::bad_code;
      return result;
    case kHttpOk:
      break;
    default:
      return result;  // no_connection
  }
  const auto json = nlohmann::json::parse(body.begin(), body.end(), nullptr, false);
  if (json.is_discarded() || !json.is_object()) return result;
  const auto success = json.find("success");
  const auto data = json.find("data");
  if (success == json.end() || !success->is_boolean() || !success->get<bool>() ||
      data == json.end() || !data->is_object()) {
    return result;
  }
  result.outcome = Outcome::accepted;
  const auto name = data->find("engineerName");
  if (name != data->end() && name->is_string()) {
    result.engineer = connect_consent::SanitizeName(name->get<std::string>(), kMaxEngineerChars);
  }
  return result;
}

std::string Message::Full() const {
  std::string text;
  for (const auto* part : {&lead, &name, &tail}) {
    if (part->empty()) continue;
    if (!text.empty()) text.push_back(' ');
    text += *part;
  }
  return text;
}

Message Describe(const RedeemResult& result) {
  switch (result.outcome) {
    case Outcome::accepted: {
      Message message;
      message.tone = Tone::success;
      if (result.engineer.empty()) {
        message.lead = "Инженер скоро подключится. Когда появится окно — нажмите „Разрешить“";
        return message;
      }
      message.lead = "Инженер";
      message.name = result.engineer;
      message.tail = "скоро подключится. Когда появится окно — нажмите „Разрешить“";
      return message;
    }
    case Outcome::wrong_code:
      return Plain(Tone::error, "Код неверный, истёк или уже использован");
    case Outcome::too_many_attempts:
      return Plain(Tone::error, "Слишком много попыток. Подождите 15 минут");
    case Outcome::bad_code:
      return Plain(Tone::error, "Нужно 6 цифр");
    case Outcome::no_connection:
      break;
  }
  return Plain(Tone::error, "Нет связи с сервисом. Проверьте интернет и попробуйте ещё раз");
}

Message Hint(Readiness readiness) {
  switch (readiness) {
    case Readiness::no_service:
      return Plain(Tone::error, "Программа собрана без адреса сервиса");
    case Readiness::waiting_id:
      return Plain(Tone::neutral, "Подключаемся к серверу…");
    case Readiness::sending:
      return Plain(Tone::neutral, "Проверяем код…");
    case Readiness::ready:
      break;
  }
  return Plain(Tone::neutral, "Введите 6 цифр, которые назвал инженер");
}

std::string ComputerIdLine(std::string_view engine_id) {
  if (!IsEngineId(engine_id)) return {};
  // Группы по три цифры с конца: 123456789 → «123 456 789».
  std::string grouped;
  for (std::size_t i = 0; i < engine_id.size(); ++i) {
    if (i > 0 && (engine_id.size() - i) % 3 == 0) grouped.push_back(' ');
    grouped.push_back(engine_id[i]);
  }
  return "ID этого компьютера: " + grouped;
}

}  // namespace one_time
}  // namespace virtualoff
