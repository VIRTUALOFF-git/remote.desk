// Служебный API: POST /api/service/devices/{id}/pass (только для remote-service).
#include <chrono>
#include <filesystem>
#include <iostream>
#include <memory>
#include <string>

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

    // Предел частоты: не больше 60 выдач в минуту (считая уже сделанные).
    int limited = 0, retry_after = 0;
    for (int i = 0; i < 70; ++i) {
      const auto response = controller.Handle(Request("999999999"));
      if (response.status == 429) {
        ++limited;
        for (const auto& [name, value] : response.headers)
          if (name == "Retry-After") retry_after = std::stoi(value);
      }
    }
    Expect(limited > 0 && retry_after >= 1 && retry_after <= 60,
           "more than 60 requests per minute are rate limited");
  }
  for (const auto* suffix : {"", "-wal", "-shm"}) std::filesystem::remove(path.string() + suffix);

  if (failures > 0) {
    std::cerr << failures << " failure(s)" << std::endl;
    return 1;
  }
  std::cout << "service_pass_api_test: OK" << std::endl;
  return 0;
}
