// Служебный API: POST /api/service/devices/{id}/pass (только для remote-service).
#include <chrono>
#include <filesystem>
#include <iostream>
#include <memory>
#include <string>
#include <vector>

#include "admin_auth.h"
#include "admin_controller.h"
#include "device_db_manager.h"
#include "transmission_manager.h"

namespace {
int failures = 0;

void Expect(bool condition, const std::string& message) {
  if (!condition) {
    std::cerr << "FAIL: " << message << std::endl;
    ++failures;
  }
}

const std::string kToken(40, 't');  // Тестовый токен, не настоящий.

AdminHttpRequest Request(const std::string& device, const std::string& body = "",
                         const std::string& authorization = "Bearer " + kToken,
                         const std::string& method = "POST") {
  AdminHttpRequest request;
  request.method = method;
  request.resource = "/api/service/devices/" + device + "/pass";
  request.body = body;
  request.content_type = "application/json";
  request.authorization = authorization;
  return request;
}

AdminHttpRequest PassStatus(const std::string& pass_id,
                            const std::string& authorization = "Bearer " + kToken,
                            const std::string& method = "GET") {
  auto request = Request("", "", authorization, method);
  request.resource = "/api/service/passes/" + pass_id;
  return request;
}

int64_t Now() {
  return std::chrono::duration_cast<std::chrono::seconds>(
             std::chrono::system_clock::now().time_since_epoch()).count();
}
}  // namespace

int main() {
  Expect(AdminController::IsServiceRoute("/api/service/devices/123/pass"),
         "service pass path is a service route");
  Expect(!AdminController::IsServiceRoute("/api/admin/overview"),
         "admin path is not a service route");
  Expect(!AdminController::IsAdminRoute("/api/service/devices/123/pass"),
         "service route is not an admin (cookie) route");

  const auto path = std::filesystem::temp_directory_path() /
      ("virtualoff_service_api_" +
       std::to_string(std::chrono::steady_clock::now().time_since_epoch().count()) + ".db");
  {
    DeviceDBManager db(path.string());
    const auto online = db.AddDevice("", "").device_id;
    const auto offline = db.AddDevice("", "").device_id;
    auto transmission = std::make_shared<TransmissionManager>();
    auto online_connection = std::make_shared<int>(1);
    transmission->BindUserToWsHandle(online, websocketpp::connection_hdl(online_connection));
    transmission->BindHostToTransmission(online, online);

    // Панель администратора выключена — служебный API от неё не зависит.
    AdminAuth admin_disabled("", "", std::chrono::seconds(60));
    AdminController controller(&admin_disabled, nullptr, transmission, &db,
                               [](const std::string&, nlohmann::json) {});

    Expect(controller.Handle(Request(online)).status == 503,
           "service API is disabled without a token");
    controller.SetServiceToken(std::string(31, 's'));
    Expect(controller.Handle(Request(online, "", "Bearer " + std::string(31, 's'))).status == 503,
           "service API is disabled with a token shorter than 32 characters");
    controller.SetServiceToken(kToken);

    Expect(controller.Handle(Request(online, "", "")).status == 401, "missing token is rejected");
    Expect(controller.Handle(Request(online, "", "Bearer wrong")).status == 401,
           "wrong token is rejected");
    Expect(controller.Handle(Request(online, "", kToken)).status == 401,
           "token without Bearer scheme is rejected");
    auto cookie_only = Request(online, "", "");
    cookie_only.cookie = "cd_admin_session=whatever";
    Expect(controller.Handle(cookie_only).status == 401, "admin cookie does not authorize");
    Expect(controller.Handle(Request(online, "", "Bearer " + kToken, "GET")).status == 405,
           "only POST issues passes");

    const auto issued = controller.Handle(Request(online));
    Expect(issued.status == 200, "pass is issued for an online device");
    const auto body = nlohmann::json::parse(issued.body, nullptr, false);
    const auto code = body.value("code", "");
    Expect(code.size() == 8, "pass code has 8 characters");
    Expect(code.find_first_not_of("23456789ABCDEFGHJKLMNPQRSTUVWXYZ") == std::string::npos,
           "pass code uses the invite alphabet");
    const auto expires_at = body.value("expires_at", int64_t{0});
    Expect(expires_at >= Now() + 115 && expires_at <= Now() + 125, "default lifetime is 120 s");
    const auto passes = db.ReadServicePasses(online, 10);
    Expect(passes.size() == 1 && passes[0].id == body.value("pass_id", "") &&
               DevicePassword::Verify(passes[0].verifier, code).has_value(),
           "issued code matches the stored hash");
    Expect(passes.empty() || passes[0].verifier.hash.find(code) == std::string::npos,
           "code itself is not stored");
    Expect(!db.ReadInvite(online), "service pass does not create a user invite");
    Expect(body.contains("consent_required") && body["consent_required"] == false,
           "answer says consent is not required by default");

    const auto custom = controller.Handle(Request(online, R"({"ttl_seconds":30})"));
    const auto custom_body = nlohmann::json::parse(custom.body, nullptr, false);
    Expect(custom.status == 200 && custom_body.value("expires_at", int64_t{0}) <= Now() + 31,
           "custom lifetime is honoured");
    for (const auto* invalid : {R"({"ttl_seconds":29})", R"({"ttl_seconds":301})",
                                R"({"ttl_seconds":"120"})", "not json", "[]"})
      Expect(controller.Handle(Request(online, invalid)).status == 400,
             std::string("invalid body is rejected: ") + invalid);

    Expect(controller.Handle(Request("999999999")).status == 404, "unknown device returns 404");
    Expect(controller.Handle(Request("bad%20id")).status == 404, "malformed device id returns 404");
    Expect(controller.Handle(Request(offline)).status == 409, "offline device returns 409");
    Expect(db.ReadServicePasses(offline, 10).empty(), "no pass is stored for an offline device");

    // Ответы 404/409 не тратят общий предел выдач.
    bool spent_on_errors = false;
    for (int i = 0; i < 70; ++i) {
      spent_on_errors |= controller.Handle(Request("999999999")).status == 429;
      spent_on_errors |= controller.Handle(Request(offline)).status == 429;
    }
    Expect(!spent_on_errors, "404 and 409 answers do not spend the rate limit");

    // Предел частоты: не больше 60 выдач в минуту (считая две уже сделанные).
    // Пропуска раскладываются по нескольким ПК, чтобы не упереться в предел на один ПК.
    std::vector<std::string> hosts{online};
    std::vector<std::shared_ptr<int>> connections;
    for (int i = 0; i < 7; ++i) {
      const auto id = db.AddDevice("", "").device_id;
      connections.push_back(std::make_shared<int>(i));
      transmission->BindUserToWsHandle(id, websocketpp::connection_hdl(connections.back()));
      transmission->BindHostToTransmission(id, id);
      hosts.push_back(id);
    }
    int issued_more = 0, limited = 0, retry_after = 0;
    for (int i = 0; i < 70; ++i) {
      const auto response = controller.Handle(Request(hosts[i % hosts.size()]));
      if (response.status == 200) ++issued_more;
      const auto error = nlohmann::json::parse(response.body, nullptr, false);
      if (response.status == 429 && error.value("error", "") == "rate_limited") {
        ++limited;
        for (const auto& [name, value] : response.headers)
          if (name == "Retry-After") retry_after = std::stoi(value);
      }
    }
    Expect(issued_more == 58, "exactly 60 passes per minute are issued");
    Expect(limited == 12 && retry_after >= 1 && retry_after <= 60,
           "more than 60 passes per minute are rate limited");
  }

  // Подбор токена: не больше 20 ответов 401 в минуту, дальше 429 без проверки токена.
  {
    DeviceDBManager db(path.string());
    const auto online = db.AddDevice("", "").device_id;
    auto transmission = std::make_shared<TransmissionManager>();
    auto connection = std::make_shared<int>(1);
    transmission->BindUserToWsHandle(online, websocketpp::connection_hdl(connection));
    transmission->BindHostToTransmission(online, online);
    AdminAuth admin_disabled("", "", std::chrono::seconds(60));
    AdminController controller(&admin_disabled, nullptr, transmission, &db,
                               [](const std::string&, nlohmann::json) {});
    controller.SetServiceToken(kToken);

    int unauthorized = 0;
    for (int i = 0; i < AdminController::kServiceAuthFailuresPerMinute; ++i)
      unauthorized += controller.Handle(Request(online, "", "Bearer wrong")).status == 401;
    Expect(unauthorized == 20, "first 20 wrong tokens per minute get 401");

    const auto blocked = controller.Handle(Request(online, "", "Bearer wrong"));
    const auto blocked_body = nlohmann::json::parse(blocked.body, nullptr, false);
    int retry_after = 0;
    for (const auto& [name, value] : blocked.headers)
      if (name == "Retry-After") retry_after = std::stoi(value);
    Expect(blocked.status == 429 && blocked_body.value("error", "") == "rate_limited",
           "21st wrong token per minute gets 429 rate_limited");
    Expect(retry_after >= 1 && retry_after <= 60, "blocked answer carries Retry-After");
    Expect(controller.Handle(Request(online)).status == 429,
           "while blocked the token is not checked at all");
    Expect(db.ReadServicePasses(online, 10).empty(), "no pass is issued while blocked");
  }

  // Согласие пользователя ПК: тело consent, ответ consent_required, состояние пропуска.
  {
    DeviceDBManager db(path.string());
    const auto online = db.AddDevice("", "").device_id;
    auto transmission = std::make_shared<TransmissionManager>();
    auto connection = std::make_shared<int>(1);
    transmission->BindUserToWsHandle(online, websocketpp::connection_hdl(connection));
    transmission->BindHostToTransmission(online, online);
    AdminAuth admin_disabled("", "", std::chrono::seconds(60));
    AdminController controller(&admin_disabled, nullptr, transmission, &db,
                               [](const std::string&, nlohmann::json) {});
    controller.SetServiceToken(kToken);

    std::string long_name;
    for (int i = 0; i < 80; ++i) long_name += "Ж";
    const auto asked = controller.Handle(Request(online,
        nlohmann::json{{"ttl_seconds", 120},
                       {"consent", {{"required", true},
                                    {"engineer", "Иван\u0001 Петров\u202e"}}}}.dump()));
    const auto asked_body = nlohmann::json::parse(asked.body, nullptr, false);
    Expect(asked.status == 200 && asked_body.value("consent_required", false) == true,
           "pass with consent is issued and says consent_required");
    auto stored = db.ReadServicePasses(online, 10);
    Expect(stored.size() == 1 && stored[0].consent_required &&
               stored[0].engineer == "Иван Петров",
           "consent flag and cleaned engineer name are stored");

    const auto long_answer = controller.Handle(Request(online,
        nlohmann::json{{"consent", {{"required", true}, {"engineer", long_name}}}}.dump()));
    stored = db.ReadServicePasses(online, 10);
    Expect(long_answer.status == 200 && !stored.empty() &&
               stored[0].engineer == long_name.substr(0, 64 * 2),
           "engineer name is cut to 64 characters");

    const auto not_asked = controller.Handle(
        Request(online, R"({"consent":{"required":false,"engineer":"X"}})"));
    Expect(not_asked.status == 200 &&
               nlohmann::json::parse(not_asked.body, nullptr, false)
                       .value("consent_required", true) == false,
           "consent.required=false does not ask");
    for (const auto* invalid : {R"({"consent":true})", R"({"consent":{"required":"yes"}})",
                                R"({"consent":{}})", R"({"consent":{"required":true,"engineer":5}})",
                                R"({"consent":[]})"})
      Expect(controller.Handle(Request(online, invalid)).status == 400,
             std::string("invalid consent is rejected: ") + invalid);

    // GET /api/service/passes/{pass_id}
    const auto pass_id = asked_body.value("pass_id", "");
    const auto status = controller.Handle(PassStatus(pass_id));
    const auto status_body = nlohmann::json::parse(status.body, nullptr, false);
    Expect(status.status == 200 && status_body.value("state", "") == "issued" &&
               status_body.contains("decided_at") && status_body["decided_at"].is_null(),
           "issued pass state has no decision time");
    Expect(db.ClaimServicePassForConsent(online, pass_id) &&
               db.FinishServicePass(online, pass_id, "consent_pending", "consent_denied"),
           "pass is decided");
    const auto decided = nlohmann::json::parse(controller.Handle(PassStatus(pass_id)).body,
                                               nullptr, false);
    Expect(decided.value("state", "") == "consent_denied" &&
               decided["decided_at"].is_number_integer() &&
               decided["decided_at"].get<int64_t>() >= Now() - 5,
           "decided pass reports state and time");
    // Инженер ушёл во время ожидания — отдельное состояние со временем ухода.
    const auto cancelled_id = nlohmann::json::parse(
        controller.Handle(Request(online, R"({"consent":{"required":true,"engineer":"X"}})"))
            .body, nullptr, false).value("pass_id", "");
    Expect(db.ClaimServicePassForConsent(online, cancelled_id) &&
               db.FinishServicePass(online, cancelled_id, "consent_pending",
                                    "consent_cancelled"),
           "pass is cancelled");
    const auto cancelled = nlohmann::json::parse(
        controller.Handle(PassStatus(cancelled_id)).body, nullptr, false);
    Expect(cancelled.value("state", "") == "consent_cancelled" &&
               cancelled["decided_at"].is_number_integer() &&
               cancelled["decided_at"].get<int64_t>() >= Now() - 5,
           "cancelled pass reports consent_cancelled and the time of leaving");
    Expect(controller.Handle(PassStatus(std::string(32, 'a'))).status == 404,
           "unknown pass returns 404");
    Expect(controller.Handle(PassStatus("..%2Fx")).status == 404, "malformed pass id returns 404");
    Expect(controller.Handle(PassStatus(pass_id, "Bearer wrong")).status == 401,
           "pass state needs the service token");
    Expect(controller.Handle(PassStatus(pass_id, "Bearer " + kToken, "POST")).status == 405,
           "pass state is GET only");
    auto issue_get = Request(online, "", "Bearer " + kToken, "GET");
    Expect(controller.Handle(issue_get).status == 405, "issuing stays POST only");

    // Неверный токен на пути состояния тратит тот же предел, что и выдача.
    for (int i = 0; i < AdminController::kServiceAuthFailuresPerMinute; ++i)
      controller.Handle(PassStatus(pass_id, "Bearer wrong"));
    Expect(controller.Handle(PassStatus(pass_id)).status == 429,
           "pass state shares the wrong-token limit");
    Expect(controller.Handle(Request(online)).status == 429,
           "issuing is blocked by wrong tokens on the state path");
  }
  for (const auto* suffix : {"", "-wal", "-shm"}) std::filesystem::remove(path.string() + suffix);

  if (failures > 0) {
    std::cerr << failures << " failure(s)" << std::endl;
    return 1;
  }
  std::cout << "service_pass_api_test: OK" << std::endl;
  return 0;
}
