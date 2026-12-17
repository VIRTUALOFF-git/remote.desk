// Согласие пользователя ПК при входе по служебному пропуску (connect_consent).
#include <chrono>
#include <filesystem>
#include <iostream>
#include <memory>
#include <string>
#include <vector>

#include "device_db_manager.h"
#include "signal_negotiation.h"
#include "transmission_manager.h"

namespace {
int failures = 0;

void Expect(bool condition, const std::string& message) {
  if (!condition) {
    std::cerr << "FAIL: " << message << std::endl;
    ++failures;
  }
}

int64_t Now() {
  return std::chrono::duration_cast<std::chrono::seconds>(
             std::chrono::system_clock::now().time_since_epoch()).count();
}

bool IsHex32(const std::string& text) {
  return text.size() == 32 && text.find_first_not_of("0123456789abcdef") == std::string::npos;
}

struct ConsentFixture {
  std::filesystem::path path = std::filesystem::temp_directory_path() /
      ("virtualoff_consent_" +
       std::to_string(std::chrono::steady_clock::now().time_since_epoch().count()) + ".db");
  std::unique_ptr<DeviceDBManager> db = std::make_unique<DeviceDBManager>(path.string());
  std::shared_ptr<TransmissionManager> transmission = std::make_shared<TransmissionManager>();
  std::unique_ptr<SignalNegotiation> negotiation =
      std::make_unique<SignalNegotiation>(transmission, db.get());
  std::vector<std::pair<std::shared_ptr<void>, json>> sent;
  std::vector<std::shared_ptr<int>> connections;
  DeviceCredential host;
  std::shared_ptr<int> host_connection;

  explicit ConsentFixture(json capabilities = json::array({"connect_consent"})) {
    negotiation->SetSendMsgCallback([this](websocketpp::connection_hdl hdl, json message) {
      sent.emplace_back(hdl.lock(), std::move(message));
    });
    host = db->AddDevice("", "");
    host_connection = Connect();
    json login = {{"type", "login"}, {"user_id", host.device_id + "@" + host.password}};
    if (!capabilities.is_null()) login["capabilities"] = capabilities;
    negotiation->login_user(Handle(host_connection), login);
    Expect(LastTo(host_connection).value("status", "") == "success", "host logs in");
    sent.clear();
  }
  ~ConsentFixture() {
    negotiation.reset();
    db.reset();
    for (const auto* suffix : {"", "-wal", "-shm"})
      std::filesystem::remove(path.string() + suffix);
  }
  std::shared_ptr<int> Connect() {
    connections.push_back(std::make_shared<int>(static_cast<int>(connections.size())));
    return connections.back();
  }
  static websocketpp::connection_hdl Handle(const std::shared_ptr<int>& connection) {
    return websocketpp::connection_hdl(connection);
  }
  std::shared_ptr<int> Controller(const std::string& id) {
    auto connection = Connect();
    transmission->BindUserToWsHandle(id, Handle(connection));
    return connection;
  }
  void Pass(const std::string& id, const std::string& code, bool consent = true) {
    DeviceDBManager::ServicePass pass{id, Now() + 120, *DevicePassword::Hash(code)};
    pass.consent_required = consent;
    pass.engineer = "Иван Петров";
    db->StoreServicePass(host.device_id, pass, 10);
  }
  void Join(const std::shared_ptr<int>& controller, const std::string& user_id,
            const std::string& code, const std::string& request_id = "") {
    json request = {{"type", "join_transmission"}, {"user_id", user_id},
                    {"transmission_id", host.device_id + "@invite:" + code}};
    if (!request_id.empty()) request["request_id"] = request_id;
    negotiation->join_transmission(Handle(controller), request, "198.51.100.7");
  }
  json LastTo(const std::shared_ptr<int>& connection) const {
    for (auto it = sent.rbegin(); it != sent.rend(); ++it)
      if (it->first == connection) return it->second;
    return json::object();
  }
  json LastConsentTo(const std::shared_ptr<int>& connection) const {
    for (auto it = sent.rbegin(); it != sent.rend(); ++it)
      if (it->first == connection && it->second.value("type", "") == "connect_consent")
        return it->second;
    return json::object();
  }
  bool Joined(const std::shared_ptr<int>& controller) const {
    return transmission->IsConnectionInTransmission(Handle(controller), host.device_id);
  }
  std::string State(const std::string& pass_id) const {
    const auto state = db->ReadServicePassState(pass_id);
    return state ? state->state : "";
  }
  bool Reply(const std::shared_ptr<int>& from, const std::string& request_id,
             const std::string& decision) {
    return negotiation->connect_consent(Handle(from),
        {{"type", "connect_consent"}, {"action", "reply"},
         {"request_id", request_id}, {"decision", decision}});
  }
};

void TestUnsupportedProgram() {
  ConsentFixture f(nullptr);  // Старая программа не сообщает capabilities.
  f.Pass("u1", "UNSUPP23");
  auto engineer = f.Controller("C-engineer");
  f.Join(engineer, "C-engineer", "UNSUPP23");
  const auto answer = f.LastTo(engineer);
  Expect(answer.value("type", "") == "user_join_transmission" &&
             answer.value("status", "") == "failed" &&
             answer.value("reason", "") == "consent_unsupported",
         "old PC program: engineer gets consent_unsupported");
  Expect(!f.Joined(engineer), "old PC program: engineer is not admitted");
  Expect(f.State("u1") == "consent_unsupported", "pass is marked consent_unsupported");
  Expect(f.LastConsentTo(f.host_connection).empty(), "old PC program is not asked");
}

void TestUnknownCapabilityIgnored() {
  ConsentFixture f(json::array({"something_else", 5}));
  f.Pass("u2", "UNSUPP34");
  auto engineer = f.Controller("C-engineer");
  f.Join(engineer, "C-engineer", "UNSUPP34");
  Expect(f.LastTo(engineer).value("reason", "") == "consent_unsupported",
         "other capabilities do not enable consent");
}

void TestAllow() {
  ConsentFixture f;
  f.Pass("a1", "ALLOW234");
  auto engineer = f.Controller("C-engineer");
  f.Join(engineer, "C-engineer", "ALLOW234", "join-1");

  const auto request = f.LastConsentTo(f.host_connection);
  const auto request_id = request.value("request_id", "");
  Expect(request.value("action", "") == "request" && IsHex32(request_id) &&
             request.value("engineer", "") == "Иван Петров" &&
             request.value("company", "") == "VIRTUAL OFFICE" &&
             request.value("timeout_seconds", 0) == 30 && request.size() == 6,
         "PC gets connect_consent request in the agreed format");
  const auto waiting = f.LastTo(engineer);
  Expect(waiting.value("type", "") == "join_delivery" &&
             waiting.value("status", "") == "waiting_consent" &&
             waiting.value("request_id", "") == "join-1" &&
             waiting.value("transmission_id", "") == f.host.device_id,
         "engineer gets join_delivery waiting_consent");
  Expect(!f.Joined(engineer), "engineer waits outside the room");
  Expect(f.State("a1") == "consent_pending", "pass is pending");

  // Повторный вход по тому же коду, пока идёт ожидание, — отказ.
  auto second = f.Controller("C-second");
  f.Join(second, "C-second", "ALLOW234");
  Expect(f.LastTo(second).value("status", "") == "failed" && !f.Joined(second),
         "pass under consent cannot be presented again");
  // Повтор того же запроса тем же инженером — снова «ждём разрешения».
  f.sent.clear();
  f.Join(engineer, "C-engineer", "ALLOW234", "join-1");
  Expect(f.LastTo(engineer).value("status", "") == "waiting_consent",
         "retry of the same join keeps waiting");
  Expect(f.LastConsentTo(f.host_connection).empty(), "retry does not ask the PC twice");

  // Ответ принимается только от соединения этого ПК и по живому request_id.
  Expect(!f.Reply(engineer, request_id, "allow"), "reply from the engineer is ignored");
  auto other_host = f.Connect();
  Expect(!f.Reply(other_host, request_id, "allow"), "reply from another connection is ignored");
  Expect(!f.Reply(f.host_connection, std::string(32, 'a'), "allow"),
         "reply with an unknown request_id is ignored");
  Expect(!f.Reply(f.host_connection, request_id, "maybe"), "unknown decision is ignored");
  Expect(!f.negotiation->connect_consent(ConsentFixture::Handle(f.host_connection),
             {{"type", "connect_consent"}, {"action", "reply"}, {"request_id", request_id}}),
         "reply without decision is ignored");
  Expect(!f.Joined(engineer) && f.State("a1") == "consent_pending",
         "ignored replies change nothing");

  Expect(f.Reply(f.host_connection, request_id, "allow"), "PC allows");
  Expect(f.Joined(engineer), "allowed engineer joins the PC");
  Expect(f.State("a1") == "consent_allowed", "pass is consent_allowed");
  const auto decided = f.db->ReadServicePassState("a1");
  Expect(decided && decided->decided_at >= Now() - 5, "decision time is stored");
  Expect(!f.Reply(f.host_connection, request_id, "deny"), "request_id is single use");
  Expect(f.Joined(engineer), "late reply does not undo the join");
}

void TestDeny() {
  ConsentFixture f;
  f.Pass("d1", "DENY2345");
  auto engineer = f.Controller("C-engineer");
  f.Join(engineer, "C-engineer", "DENY2345", "join-2");
  const auto request_id = f.LastConsentTo(f.host_connection).value("request_id", "");
  Expect(f.Reply(f.host_connection, request_id, "deny"), "PC denies");
  const auto answer = f.LastTo(engineer);
  Expect(answer.value("type", "") == "user_join_transmission" &&
             answer.value("status", "") == "failed" &&
             answer.value("reason", "") == "consent_denied" &&
             answer.value("request_id", "") == "join-2",
         "engineer gets consent_denied");
  Expect(!f.Joined(engineer), "denied engineer is not admitted");
  Expect(f.State("d1") == "consent_denied", "pass is consent_denied");
  f.Join(engineer, "C-engineer", "DENY2345");
  Expect(!f.Joined(engineer), "denied pass cannot be used again");
}

void TestTimeout() {
  ConsentFixture f;
  f.Pass("t1", "TIME2345");
  auto engineer = f.Controller("C-engineer");
  f.Join(engineer, "C-engineer", "TIME2345");
  const auto request_id = f.LastConsentTo(f.host_connection).value("request_id", "");
  const auto start = std::chrono::steady_clock::now();
  f.negotiation->TickConsents(start + std::chrono::seconds(29));
  Expect(f.State("t1") == "consent_pending", "29 seconds: still waiting");
  f.negotiation->TickConsents(start + std::chrono::seconds(31));
  const auto answer = f.LastTo(engineer);
  Expect(answer.value("status", "") == "failed" &&
             answer.value("reason", "") == "consent_timeout",
         "engineer gets consent_timeout after 30 seconds");
  const auto cancel = f.LastConsentTo(f.host_connection);
  Expect(cancel.value("action", "") == "cancel" && cancel.value("request_id", "") == request_id &&
             cancel.size() == 3,
         "PC gets cancel for the expired request");
  Expect(f.State("t1") == "consent_timeout", "pass is consent_timeout");
  Expect(!f.Reply(f.host_connection, request_id, "allow"), "late allow is ignored");
  Expect(!f.Joined(engineer), "late allow does not admit");
}

void TestEngineerLeaves() {
  ConsentFixture f;
  f.Pass("l1", "LEAVE234");
  auto engineer = f.Controller("C-engineer");
  f.Join(engineer, "C-engineer", "LEAVE234");
  const auto request_id = f.LastConsentTo(f.host_connection).value("request_id", "");
  f.negotiation->ForgetSignalingHandle(ConsentFixture::Handle(engineer));
  const auto cancel = f.LastConsentTo(f.host_connection);
  Expect(cancel.value("action", "") == "cancel" && cancel.value("request_id", "") == request_id,
         "PC gets cancel when the engineer leaves");
  Expect(f.State("l1") == "consent_cancelled", "pass is consent_cancelled, not expired");
  const auto left = f.db->ReadServicePassState("l1");
  Expect(left && left->decided_at >= Now() - 5, "time of leaving is stored as decided_at");
  Expect(!f.Reply(f.host_connection, request_id, "allow"), "allow after leave is ignored");
}

// Соединение инженера пропало, а ПК ответил раньше, чем сервер это заметил.
void TestEngineerGoneBeforeReply() {
  ConsentFixture f;
  f.Pass("g1", "GONE2345");
  auto engineer = f.Controller("C-engineer");
  f.Join(engineer, "C-engineer", "GONE2345");
  const auto request_id = f.LastConsentTo(f.host_connection).value("request_id", "");
  f.sent.clear();  // Журнал отправок тоже держит соединение.
  engineer.reset();
  f.connections.pop_back();  // Последнее соединение — инженер: оно закрылось.
  Expect(f.Reply(f.host_connection, request_id, "allow"), "reply is accepted");
  Expect(f.State("g1") == "consent_cancelled", "gone engineer: pass is consent_cancelled");
  const auto state = f.db->ReadServicePassState("g1");
  Expect(state && state->decided_at >= Now() - 5, "gone engineer: decision time is stored");
}

// Разрешили, но войти не удалось (ПК уже не в комнате) — инженеру явный отказ.
void TestAllowedButNotAdmitted() {
  ConsentFixture f;
  f.Pass("x1", "FAIL2345");
  auto engineer = f.Controller("C-engineer");
  f.Join(engineer, "C-engineer", "FAIL2345", "join-x");
  const auto request_id = f.LastConsentTo(f.host_connection).value("request_id", "");
  f.transmission->ReleaseTransmission(f.host.device_id);
  f.sent.clear();
  Expect(f.Reply(f.host_connection, request_id, "allow"), "PC allows");
  Expect(!f.Joined(engineer), "engineer is not admitted");
  const auto answer = f.LastTo(engineer);
  Expect(answer.value("type", "") == "user_join_transmission" &&
             answer.value("status", "") == "failed" &&
             answer.value("reason", "") == "consent_join_failed" &&
             answer.value("request_id", "") == "join-x" &&
             !answer.value("error_code", "").empty(),
         "engineer gets an explicit consent_join_failed answer");
  int answers = 0;
  for (const auto& [to, message] : f.sent)
    if (to == engineer && message.value("type", "") == "user_join_transmission") ++answers;
  Expect(answers == 1, "engineer gets exactly one answer");
  Expect(f.State("x1") == "consent_allowed", "decision is still recorded as allowed");
}

void TestNoConsentUnchanged() {
  ConsentFixture f;
  f.Pass("n1", "NOASK234", false);
  auto engineer = f.Controller("C-engineer");
  f.Join(engineer, "C-engineer", "NOASK234");
  Expect(f.Joined(engineer), "pass without consent joins at once");
  Expect(f.LastConsentTo(f.host_connection).empty(), "PC is not asked");
  Expect(f.State("n1") == "used", "pass is used");
}
}  // namespace

int main() {
  TestUnsupportedProgram();
  TestUnknownCapabilityIgnored();
  TestAllow();
  TestDeny();
  TestTimeout();
  TestEngineerLeaves();
  TestEngineerGoneBeforeReply();
  TestAllowedButNotAdmitted();
  TestNoConsentUnchanged();
  if (failures > 0) {
    std::cerr << failures << " failure(s)" << std::endl;
    return 1;
  }
  std::cout << "service_pass_consent_test: OK" << std::endl;
  return 0;
}
