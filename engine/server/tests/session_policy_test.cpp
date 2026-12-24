// Запрет файлов, имя инженера для плашки и «Прервать» (docs/specs/2026-12-24-session-plaque.md).
#include <chrono>
#include <filesystem>
#include <iostream>
#include <memory>
#include <string>
#include <vector>

#include "admin_auth.h"
#include "admin_controller.h"
#include "device_db_manager.h"
#include "signal_negotiation.h"
#include "transmission_manager.h"

namespace {
int failures = 0;
void Expect(bool condition, const std::string& message) {
  if (condition) return;
  std::cerr << "FAIL: " << message << std::endl;
  ++failures;
}
const std::string kToken(40, 't');  // Тестовый токен, не настоящий.
int64_t NowMs() {
  return std::chrono::duration_cast<std::chrono::milliseconds>(
             std::chrono::system_clock::now().time_since_epoch()).count();
}

struct Fixture {
  std::filesystem::path path = std::filesystem::temp_directory_path() /
      ("virtualoff_policy_" +
       std::to_string(std::chrono::steady_clock::now().time_since_epoch().count()) + ".db");
  std::unique_ptr<DeviceDBManager> db = std::make_unique<DeviceDBManager>(path.string());
  std::shared_ptr<TransmissionManager> transmission = std::make_shared<TransmissionManager>();
  std::unique_ptr<SignalNegotiation> negotiation =
      std::make_unique<SignalNegotiation>(transmission, db.get());
  AdminAuth auth{"", "", std::chrono::seconds(60)};
  std::unique_ptr<AdminController> admin;
  std::vector<std::pair<std::shared_ptr<void>, json>> sent;
  std::vector<std::shared_ptr<int>> connections;
  DeviceCredential pc;
  std::shared_ptr<int> host;

  explicit Fixture(json capabilities = json::array({"connect_consent", "session_policy"})) {
    negotiation->SetSendMsgCallback([this](websocketpp::connection_hdl hdl, json message) {
      sent.emplace_back(hdl.lock(), std::move(message));
    });
    admin = std::make_unique<AdminController>(&auth, nullptr, transmission, db.get(),
        [this](const std::string& user, nlohmann::json message) {
          // Как в бою (signal_server.cpp): соединение ищется по комнате из сообщения.
          const auto to = transmission->GetWsHandle(user, message.value("transmission_id", "")).lock();
          if (to) sent.emplace_back(to, std::move(message));
        });
    admin->SetServiceToken(kToken);
    pc = db->AddDevice("", "");
    host = Login(capabilities);
  }
  ~Fixture() {
    admin.reset();
    negotiation.reset();
    db.reset();
    for (const auto* suffix : {"", "-wal", "-shm"})
      std::filesystem::remove(path.string() + suffix);
  }
  std::shared_ptr<int> Connect() {
    connections.push_back(std::make_shared<int>(0));
    return connections.back();
  }
  std::shared_ptr<int> Login(json capabilities) {
    auto connection = Connect();
    json login = {{"type", "login"}, {"user_id", pc.device_id + "@" + pc.password}};
    if (!capabilities.is_null()) login["capabilities"] = std::move(capabilities);
    negotiation->login_user(websocketpp::connection_hdl(connection), login);
    return connection;
  }
  std::shared_ptr<int> Join(const std::string& id, const std::string& secret) {
    auto connection = Connect();
    transmission->BindUserToWsHandle(id, websocketpp::connection_hdl(connection));
    negotiation->join_transmission(websocketpp::connection_hdl(connection),
        {{"type", "join_transmission"}, {"user_id", id},
         {"transmission_id", pc.device_id + "@" + secret}}, "198.51.100.7");
    return connection;
  }
  void Pass(const std::string& code) {
    DeviceDBManager::ServicePass pass{"p-" + code, NowMs() / 1000 + 120, *DevicePassword::Hash(code)};
    pass.engineer = "Иван Петров";
    db->StoreServicePass(pc.device_id, pass, 10);
  }
  json Last(const std::shared_ptr<int>& to, const std::string& type) const {
    for (auto it = sent.rbegin(); it != sent.rend(); ++it)
      if (it->first == to && it->second.value("type", "") == type) return it->second;
    return json::object();
  }
  AdminHttpResponse Call(const std::string& method, const std::string& path_name,
                         const std::string& body = "", const std::string& token = kToken) {
    AdminHttpRequest request;
    request.method = method;
    request.resource = path_name;
    request.body = body;
    request.authorization = "Bearer " + token;
    return admin->Handle(request);
  }
  AdminHttpResponse Deny(const json& ids) {
    return Call("POST", "/api/service/policies", json{{"files_denied", ids}}.dump());
  }
};

void TestLoginGetsPolicy() {
  Fixture f;
  Expect(f.Last(f.host, "session_policy").value("files", false), "files are allowed by default");
  Expect(f.db->HasPolicyProgram(f.pc.device_id), "program support is remembered");
  f.Deny({f.pc.device_id});
  const auto again = f.Login(json::array({"session_policy"}));
  Expect(!f.Last(again, "session_policy").value("files", true), "a new login gets the ban");
}

void TestOldProgram() {
  Fixture f(nullptr);
  Expect(f.Last(f.host, "session_policy").empty(), "old program gets no policy at login");
  const auto answer = json::parse(f.Deny({f.pc.device_id}).body);
  Expect(answer["programs"][f.pc.device_id] == false, "old program is reported");
  f.Pass("OLDPROG2");
  const auto guest = f.Join("C-one", "invite:OLDPROG2");
  Expect(f.Last(f.host, "session_peer").empty(), "old program is not told the name");
  const auto policy = f.Last(guest, "session_policy");
  Expect(policy.value("files", true) == false && policy.value("enforced", true) == false,
         "engineer sees that the ban does not work");
  Expect(!f.negotiation->session_interrupt(websocketpp::connection_hdl(f.host)),
         "old program cannot interrupt");
}

void TestNames() {
  Fixture f;
  f.Pass("NAMED234");
  f.Join("C-one", "invite:NAMED234");
  const auto named = f.Last(f.host, "session_peer");
  Expect(named.value("user_id", "") == "C-one" && named.value("engineer", "") == "Иван Петров",
         "PC is told who connects by a pass");
  size_t peer = 0, join = 0;
  for (size_t i = 0; i < f.sent.size(); ++i) {
    if (f.sent[i].first != f.host) continue;
    if (f.sent[i].second.value("type", "") == "session_peer") peer = i;
    if (f.sent[i].second.value("type", "") == "user_join_transmission") join = i;
  }
  Expect(peer < join, "the name comes before the admission");
  f.Join("C-two", f.pc.password);
  const auto anonymous = f.Last(f.host, "session_peer");
  Expect(anonymous.value("user_id", "") == "C-two" && anonymous.value("engineer", "x").empty(),
         "password login has an explicitly empty name");
}

void TestNameAfterConsent() {
  Fixture f;
  DeviceDBManager::ServicePass pass{"c1", NowMs() / 1000 + 120, *DevicePassword::Hash("CONSENT2")};
  pass.consent_required = true;
  pass.engineer = "Анна";
  f.db->StoreServicePass(f.pc.device_id, pass, 10);
  f.Join("C-one", "invite:CONSENT2");
  Expect(f.Last(f.host, "session_peer").empty(), "no name before the answer");
  const auto request = f.Last(f.host, "connect_consent").value("request_id", "");
  f.negotiation->connect_consent(websocketpp::connection_hdl(f.host),
      {{"type", "connect_consent"}, {"action", "reply"}, {"request_id", request}, {"decision", "allow"}});
  Expect(f.Last(f.host, "session_peer").value("engineer", "") == "Анна", "name after consent");
}

void TestPolicyChange() {
  Fixture f;
  const auto guest = f.Join("C-one", f.pc.password);
  Expect(f.Last(guest, "session_policy").value("files", false), "guest starts with files allowed");
  f.sent.clear();
  const auto answer = f.Deny({f.pc.device_id, "unknown-1"});
  Expect(answer.status == 200, "policy is accepted");
  const auto programs = json::parse(answer.body)["programs"];
  Expect(programs[f.pc.device_id] == true && programs["unknown-1"] == false, "support by device");
  Expect(!f.Last(f.host, "session_policy").value("files", true), "PC gets the ban at once");
  const auto policy = f.Last(guest, "session_policy");
  Expect(!policy.value("files", true) && policy.value("enforced", false), "guest gets the ban");
  f.sent.clear();
  f.Deny({f.pc.device_id});
  Expect(f.sent.empty(), "nothing is sent when nothing changed for the PC");
  f.Deny(json::array());
  Expect(f.Last(f.host, "session_policy").value("files", false), "ban is lifted");
}

void TestPolicyRequests() {
  Fixture f;
  const std::string url = "/api/service/policies";
  Expect(f.Call("GET", url).status == 405, "policies are POST only");
  Expect(f.Call("POST", url, "{}", std::string(40, 'x')).status == 401, "token is required");
  for (const auto* body : {"", "[]", "{}", R"({"files_denied":"1"})", R"({"files_denied":[1]})",
                           R"({"files_denied":[""]})", R"({"files_denied":["a b"]})"})
    Expect(f.Call("POST", url, body).status == 400, std::string("bad body is rejected: ") + body);
  f.Deny({f.pc.device_id});
  f.Call("POST", url, R"({"files_denied":["ok","a/b"]})");
  Expect(f.db->FilesDenied(f.pc.device_id), "a rejected list changes nothing");
}

void TestInterrupt() {
  Fixture f;
  const auto one = f.Join("C-one", f.pc.password), two = f.Join("C-two", f.pc.password);
  Expect(!f.negotiation->session_interrupt(websocketpp::connection_hdl(one)),
         "engineer cannot interrupt for the PC");
  const auto before = NowMs();
  Expect(f.negotiation->session_interrupt(websocketpp::connection_hdl(f.host)), "PC interrupts");
  for (const auto& guest : {one, two})
    Expect(f.Last(guest, "session_interrupted").value("transmission_id", "") == f.pc.device_id,
           "every engineer is told");
  auto list = json::parse(f.Call("GET", "/api/service/interrupts").body)["interrupts"];
  Expect(list.size() == 1 && list[0]["device_id"] == f.pc.device_id &&
             list[0]["at_ms"].get<int64_t>() >= before && list[0]["id"].get<std::string>().size() == 32,
         "interruption is reported");
  const auto first = list[0]["id"];
  f.negotiation->session_interrupt(websocketpp::connection_hdl(f.host));
  list = json::parse(f.Call("GET", "/api/service/interrupts").body)["interrupts"];
  Expect(list.size() == 1 && list[0]["id"] != first, "only the latest one is kept, with a new id");
  f.db->RecordInterrupt("old", "x", before - 25LL * 3600 * 1000);
  list = json::parse(f.Call("GET", "/api/service/interrupts").body)["interrupts"];
  Expect(list.size() == 1, "older than a day is dropped");
  DeviceDBManager reader(f.path.string(), DeviceDBManager::OpenMode::ReadOnly);
  Expect(reader.ReadInterrupts(before - 1000).size() == 1 && reader.ReadInterrupts(before + 3600000).empty(),
         "read-only connection filters by age itself");
  Expect(f.Call("POST", "/api/service/interrupts").status == 405, "interrupts are GET only");
}
}  // namespace

int main() {
  TestLoginGetsPolicy();
  TestOldProgram();
  TestNames();
  TestNameAfterConsent();
  TestPolicyChange();
  TestPolicyRequests();
  TestInterrupt();
  if (failures > 0) {
    std::cerr << failures << " failure(s)" << std::endl;
    return 1;
  }
  std::cout << "session_policy_test: OK" << std::endl;
  return 0;
}
