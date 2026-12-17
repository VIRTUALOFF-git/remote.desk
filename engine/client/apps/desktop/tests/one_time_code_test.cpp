// Проверки логики разовой программы: ввод кода, тело запроса redeem,
// адрес сервиса и разбор ответа в текст для пользователя.
#include <iostream>
#include <string>

#include <nlohmann/json.hpp>

#include "features/one_time/one_time_code.h"

namespace {
using namespace virtualoff::one_time;
using Json = nlohmann::json;

bool Expect(bool condition, const char* message) {
  if (condition) return true;
  std::cerr << "FAIL: " << message << '\n';
  return false;
}

bool NormalizesCodeInput() {
  bool ok = true;
  ok &= Expect(NormalizeCodeInput("123456") == "123456", "six digits are kept");
  ok &= Expect(NormalizeCodeInput("12 34-56") == "123456", "separators are dropped");
  ok &= Expect(NormalizeCodeInput("1234567890") == "123456", "input is cut to six digits");
  ok &= Expect(NormalizeCodeInput("abc") == "", "letters are dropped");
  ok &= Expect(NormalizeCodeInput("١٢٣") == "", "non-ASCII digits are dropped");
  ok &= Expect(NormalizeCodeInput("") == "", "empty input stays empty");
  return ok;
}

bool ChecksCompleteCodeAndEngineId() {
  bool ok = true;
  ok &= Expect(IsCompleteCode("000000"), "six zeros are a complete code");
  ok &= Expect(!IsCompleteCode("12345"), "five digits are not enough");
  ok &= Expect(!IsCompleteCode("1234567"), "seven digits are too many");
  ok &= Expect(!IsCompleteCode("12345a"), "letters are not a code");
  ok &= Expect(IsEngineId("123456789"), "nine-digit engine id is valid");
  ok &= Expect(!IsEngineId(""), "empty engine id is invalid");
  ok &= Expect(!IsEngineId("C-123"), "engine id is digits only");
  ok &= Expect(IsEngineId(std::string(64, '1')), "64 digits are allowed");
  ok &= Expect(!IsEngineId(std::string(65, '1')), "65 digits are too many");
  return ok;
}

bool BuildsEscapedRedeemBody() {
  bool ok = true;
  const auto body = BuildRedeemBody("123456", "987654321", "BUH-01");
  const auto json = Json::parse(body);
  ok &= Expect(json.at("code") == "123456", "code is sent");
  ok &= Expect(json.at("engineId") == "987654321", "engine id is sent");
  ok &= Expect(json.at("hostname") == "BUH-01", "hostname is sent");
  ok &= Expect(json.size() == 3, "body has exactly three fields");

  const auto tricky = Json::parse(BuildRedeemBody("123456", "1", "PC\"\\\n\x01\xE2\x80\xAE" "evil"));
  const auto hostname = tricky.at("hostname").get<std::string>();
  ok &= Expect(hostname.find('"') != std::string::npos, "quote survives as JSON-escaped text");
  ok &= Expect(hostname.find('\n') == std::string::npos, "control characters are removed");
  ok &= Expect(hostname.find('\x01') == std::string::npos, "control byte is removed");
  ok &= Expect(hostname.find("\xE2\x80\xAE") == std::string::npos, "direction override is removed");

  const auto broken = Json::parse(BuildRedeemBody("123456", "1", "\xFF\xFE-PC"));
  ok &= Expect(broken.at("hostname").is_string(), "invalid UTF-8 does not break the body");

  std::string longest;
  for (int i = 0; i < 100; ++i) longest += "Ж";
  const auto cut = Json::parse(BuildRedeemBody("123456", "1", longest)).at("hostname").get<std::string>();
  ok &= Expect(cut.size() == 64 * 2, "hostname is cut to 64 characters, not bytes");
  return ok;
}

bool ParsesServiceAddress() {
  bool ok = true;
  const auto plain = RedeemEndpoint("https://service.example");
  ok &= Expect(plain && plain->origin == "https://service.example", "origin is kept");
  ok &= Expect(plain && plain->path == "/api/quick-codes/redeem", "redeem path is appended");
  const auto prefixed = RedeemEndpoint(" https://service.example:8443/remote/ ");
  ok &= Expect(prefixed && prefixed->origin == "https://service.example:8443", "port is kept");
  ok &= Expect(prefixed && prefixed->path == "/remote/api/quick-codes/redeem", "path prefix is kept");
  ok &= Expect(!RedeemEndpoint(""), "empty address means no service");
  ok &= Expect(!RedeemEndpoint("http://service.example"), "plain HTTP is refused");
  ok &= Expect(!RedeemEndpoint("https://"), "address without host is refused");
  ok &= Expect(!RedeemEndpoint("https://user@service.example"), "credentials are refused");
  ok &= Expect(!RedeemEndpoint("https://service.example/?x=1"), "query is refused");
  return ok;
}

bool ParsesRedeemResponses() {
  bool ok = true;
  const auto accepted = ParseRedeemResponse(
      200, R"({"success":true,"data":{"sessionId":"s1","engineerName":"Иван Петров"}})");
  ok &= Expect(accepted.outcome == Outcome::accepted, "200 with data is accepted");
  ok &= Expect(accepted.engineer == "Иван Петров", "engineer name is read");
  const auto message = Describe(accepted);
  ok &= Expect(message.tone == Tone::success, "accepted is a success");
  ok &= Expect(message.Full() ==
                   "Инженер Иван Петров скоро подключится. Когда появится окно — нажмите „Разрешить“",
               "accepted text matches the specification");

  std::string long_name;
  for (int i = 0; i < 80; ++i) long_name += "Я";
  const auto trimmed = ParseRedeemResponse(
      200, Json{{"success", true}, {"data", {{"engineerName", long_name + "\n<b>"}}}}.dump());
  ok &= Expect(trimmed.engineer.size() == 64 * 2, "engineer name is cut to 64 characters");

  const auto nameless = Describe(ParseRedeemResponse(200, R"({"success":true,"data":{}})"));
  ok &= Expect(nameless.tone == Tone::success && nameless.name.empty(), "missing name still succeeds");

  ok &= Expect(Describe(ParseRedeemResponse(404, "")).Full() ==
                   "Код неверный, истёк или уже использован", "404 text");
  ok &= Expect(Describe(ParseRedeemResponse(429, "")).Full() ==
                   "Слишком много попыток. Подождите 15 минут", "429 text");
  ok &= Expect(Describe(ParseRedeemResponse(400, "")).Full() == "Нужно 6 цифр", "400 text");
  const std::string offline = "Нет связи с сервисом. Проверьте интернет и попробуйте ещё раз";
  ok &= Expect(Describe(ParseRedeemResponse(0, "")).Full() == offline, "network failure text");
  ok &= Expect(Describe(ParseRedeemResponse(500, "")).Full() == offline, "server error text");
  ok &= Expect(Describe(ParseRedeemResponse(200, "not json")).Full() == offline, "broken JSON text");
  ok &= Expect(Describe(ParseRedeemResponse(200, R"({"success":false})")).Full() == offline,
               "unsuccessful 200 text");
  ok &= Expect(Describe(ParseRedeemResponse(404, "")).tone == Tone::error, "404 is an error");
  return ok;
}

bool DescribesReadinessAndComputerId() {
  bool ok = true;
  ok &= Expect(Hint(Readiness::no_service).Full() == "Программа собрана без адреса сервиса",
               "no service text");
  ok &= Expect(Hint(Readiness::no_service).tone == Tone::error, "no service is an error");
  ok &= Expect(Hint(Readiness::waiting_id).Full() == "Подключаемся к серверу…", "waiting id text");
  ok &= Expect(ComputerIdLine("123456789") == "ID этого компьютера: 123 456 789", "id is grouped");
  ok &= Expect(ComputerIdLine("1234") == "ID этого компьютера: 1 234", "short id is grouped");
  ok &= Expect(ComputerIdLine("").empty(), "no id, no line");
  return ok;
}

}  // namespace

int main() {
  bool ok = true;
  ok &= NormalizesCodeInput();
  ok &= ChecksCompleteCodeAndEngineId();
  ok &= BuildsEscapedRedeemBody();
  ok &= ParsesServiceAddress();
  ok &= ParsesRedeemResponses();
  ok &= DescribesReadinessAndComputerId();
  if (!ok) return 1;
  std::cout << "one_time_code_test: ok\n";
  return 0;
}
