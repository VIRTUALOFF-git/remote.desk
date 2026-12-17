// Служебные одноразовые пропуска remote-service: хранение, вход, гашение.
#include <chrono>
#include <filesystem>
#include <functional>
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

DeviceDBManager::ServicePass MakePass(const std::string& id, const std::string& code,
                                      int64_t expires_at) {
  return {id, expires_at, *DevicePassword::Hash(code)};
}

std::filesystem::path TempDb(const std::string& name) {
  return std::filesystem::temp_directory_path() /
         ("virtualoff_service_pass_" + name + "_" +
          std::to_string(std::chrono::steady_clock::now().time_since_epoch().count()) + ".db");
}

void RemoveDb(const std::filesystem::path& path) {
  for (const auto* suffix : {"", "-wal", "-shm"})
    std::filesystem::remove(path.string() + suffix);
}

void TestGeneratedCode() {
  const auto code = DevicePassword::GenerateInviteCode();
  Expect(code.size() == 8, "invite code has 8 characters");
  Expect(code.find_first_not_of("23456789ABCDEFGHJKLMNPQRSTUVWXYZ") == std::string::npos,
         "invite code uses the unambiguous alphabet");
  Expect(DevicePassword::GenerateInviteCode() != code, "invite codes are random");
}

void TestStorage() {
  const auto path = TempDb("storage");
  {
    DeviceDBManager db(path.string());
    const auto host = db.AddDevice("", "").device_id;
    const auto other = db.AddDevice("", "").device_id;

    // Приглашение пользователя ПК не должно затираться служебными пропусками.
    DeviceDBManager::Invite invite{"user-invite", "timed", Now() + 600,
                                   *DevicePassword::Hash("USERCODE"), -1};
    Expect(db.StoreInvite(host, invite), "user invite is stored");
    // Один предел живых пропусков на ПК — общий для выдачи и проверки при входе.
    Expect(DeviceDBManager::kMaxActiveServicePasses == 10,
           "single limit of active service passes per device is 10");

    Expect(db.StoreServicePass(host, MakePass("p1", "AAAAAAAA", Now() + 120), 10) ==
               DeviceDBManager::ServicePassStore::Stored,
           "service pass is stored for a known device");
    Expect(db.StoreServicePass(host, MakePass("p2", "BBBBBBBB", Now() + 120), 10) ==
               DeviceDBManager::ServicePassStore::Stored,
           "several service passes per device are allowed");
    Expect(db.StoreServicePass("999999999", MakePass("p3", "CCCCCCCC", Now() + 120), 10) ==
               DeviceDBManager::ServicePassStore::UnknownDevice,
           "service pass for an unknown device is rejected");

    const auto stored = db.ReadInvite(host);
    Expect(stored && stored->id == "user-invite", "user invite survives service passes");

    auto passes = db.ReadServicePasses(host, 10);
    Expect(passes.size() == 2, "both active service passes are read");
    Expect(db.ReadServicePasses(other, 10).empty(), "passes belong to their device only");

    Expect(db.UseServicePass(host, "p1"), "first use consumes the pass");
    Expect(!db.UseServicePass(host, "p1"), "second use of the same pass fails");
    Expect(!db.UseServicePass(other, "p2"), "pass cannot be used for another device");
    passes = db.ReadServicePasses(host, 10);
    Expect(passes.size() == 1 && passes[0].id == "p2", "consumed pass is no longer active");

    // Истёкший пропуск не читается, не гасится и удаляется чисткой.
    Expect(db.StoreServicePass(host, MakePass("old", "DDDDDDDD", Now() - 1), 10) ==
               DeviceDBManager::ServicePassStore::Stored,
           "expired pass row can be written (for the cleanup check)");
    Expect(!db.UseServicePass(host, "old"), "expired pass cannot be used");
    Expect(db.ReadServicePasses(host, 10).size() == 1, "expired pass is not read");
    // Итог хранится не меньше 15 минут: недавно истёкший пропуск остаётся.
    db.CleanupServicePasses();
    auto old_state = db.ReadServicePassState("old");
    Expect(old_state && old_state->state == "expired" && old_state->decided_at == 0,
           "recently expired pass is kept and reported as expired");
    Expect(db.StoreServicePass(host, MakePass("ancient", "DDDDDDDD", Now() - 901), 10) ==
               DeviceDBManager::ServicePassStore::Stored,
           "long expired pass row can be written");
    Expect(db.CleanupServicePasses() >= 1, "cleanup removes passes expired over 15 minutes ago");
    Expect(!db.ReadServicePassState("ancient"), "pass expired over 15 minutes ago is gone");
    auto used_state = db.ReadServicePassState("p1");
    Expect(used_state && used_state->state == "used" && used_state->decided_at >= Now() - 5,
           "used pass is reported as used with its time");
    Expect(!db.ReadServicePassState("no-such-pass"), "unknown pass has no state");

    // Предел действующих пропусков на ПК.
    for (int i = 0; i < 2; ++i)
      db.StoreServicePass(other, MakePass("cap" + std::to_string(i), "EEEEEEEE", Now() + 120), 2);
    Expect(db.StoreServicePass(other, MakePass("cap-over", "EEEEEEEE", Now() + 120), 2) ==
               DeviceDBManager::ServicePassStore::TooMany,
           "active passes per device are capped");

    Expect(db.RemoveDevice(other), "device is removed");
    Expect(db.ReadServicePasses(other, 10).empty(), "removing a device removes its passes");
  }
  RemoveDb(path);
}

void TestCleanEngineerName() {
  using DB = DeviceDBManager;
  Expect(DB::CleanEngineerName("Иван Петров") == "Иван Петров", "plain name is kept");
  Expect(DB::CleanEngineerName(std::string("Иван\x01Петров\x7f")) == "ИванПетров",
         "ASCII control characters are removed");
  Expect(DB::CleanEngineerName(std::string("Иван\n\tПетров")) == "Иван Петров",
         "line breaks and tabs become one space, as in the PC program");
  Expect(DB::CleanEngineerName("A\xE2\x80\x8B" "B\xE2\x80\x8C" "C\xE2\x80\x8D" "D") == "ABCD",
         "zero-width space, non-joiner and joiner are removed");
  Expect(DB::CleanEngineerName("A\xE2\x81\xA0" "B\xEF\xBB\xBF" "C") == "ABC",
         "word joiner and BOM are removed");
  Expect(DB::CleanEngineerName("  Иван \xC2\xA0\xE3\x80\x80  Петров \t ") == "Иван Петров",
         "spaces are collapsed and trimmed at both ends");
  Expect(DB::CleanEngineerName(" \xE2\x80\x8B \t").empty(), "blank name becomes empty");
  Expect(DB::CleanEngineerName(std::string(63, 'a') + " b") == std::string(63, 'a'),
         "cut does not leave a trailing space");
  Expect(DB::CleanEngineerName("A\xC2\x85" "B") == "AB", "C1 control characters are removed");
  Expect(DB::CleanEngineerName("A\xE2\x80\xAE" "B\xE2\x81\xA6" "C") == "ABC",
         "text direction overrides are removed");
  Expect(DB::CleanEngineerName("A\xFF\xC3" "B") == "AB", "broken UTF-8 bytes are removed");
  std::string long_name;
  for (int i = 0; i < 70; ++i) long_name += "Я";
  const auto cut = DB::CleanEngineerName(long_name);
  Expect(cut.size() == 64 * 2, "name is cut to 64 characters on a character boundary");
  Expect(DB::CleanEngineerName(std::string(100, 'a')).size() == 64, "ASCII name is cut to 64");
}

void TestConsentStorage() {
  const auto path = TempDb("consent_storage");
  {
    DeviceDBManager db(path.string());
    const auto host = db.AddDevice("", "").device_id;
    auto pass = MakePass("c1", "CONSENT2", Now() + 120);
    pass.consent_required = true;
    pass.engineer = std::string("Иван\x01 Петров");
    Expect(db.StoreServicePass(host, pass, 10) == DeviceDBManager::ServicePassStore::Stored,
           "consent pass is stored");
    auto read = db.ReadServicePasses(host, 10);
    Expect(read.size() == 1 && read[0].consent_required && read[0].engineer == "Иван Петров",
           "consent flag and cleaned engineer name are stored");
    auto state = db.ReadServicePassState("c1");
    Expect(state && state->state == "issued" && state->decided_at == 0, "new pass is issued");

    Expect(!db.FinishServicePass(host, "c1", "consent_pending", "consent_allowed"),
           "issued pass cannot be decided without a pending request");
    Expect(db.ClaimServicePassForConsent(host, "c1"), "issued pass is claimed for consent");
    Expect(!db.ClaimServicePassForConsent(host, "c1"), "pass is claimed only once");
    Expect(db.ReadServicePasses(host, 10).empty(), "pending pass cannot be presented again");
    Expect(!db.UseServicePass(host, "c1"), "pending pass cannot be used directly");
    state = db.ReadServicePassState("c1");
    Expect(state && state->state == "consent_pending" && state->decided_at == 0,
           "claimed pass is pending");
    Expect(db.FinishServicePass(host, "c1", "consent_pending", "consent_allowed"),
           "pending pass is allowed");
    Expect(!db.FinishServicePass(host, "c1", "consent_pending", "consent_denied"),
           "decision is final");
    state = db.ReadServicePassState("c1");
    Expect(state && state->state == "consent_allowed" && state->decided_at >= Now() - 5,
           "allowed state with decision time");
    // Живых пропусков на ПК: решённый пропуск предел не занимает.
    db.StoreServicePass(host, MakePass("c2", "CONSENT3", Now() + 120), 1);
    Expect(db.ReadServicePasses(host, 10).size() == 1, "decided pass does not hold the limit");
    Expect(db.FinishServicePass(host, "c2", "issued", "consent_unsupported"),
           "issued pass is marked unsupported");
    state = db.ReadServicePassState("c2");
    Expect(state && state->state == "consent_unsupported", "unsupported state is stored");
    Expect(db.ReadServicePasses(host, 10).empty(), "unsupported pass is burnt");
    // Инженер ушёл во время ожидания: consent_cancelled со временем ухода.
    auto cancel = MakePass("c8", "CONSENT8", Now() + 120);
    cancel.consent_required = true;
    db.StoreServicePass(host, cancel, 10);
    Expect(db.ClaimServicePassForConsent(host, "c8") &&
               db.FinishServicePass(host, "c8", "consent_pending", "consent_cancelled"),
           "pending pass is cancelled");
    const auto cancelled = db.ReadServicePassState("c8");
    Expect(cancelled && cancelled->state == "consent_cancelled" &&
               cancelled->decided_at >= Now() - 5,
           "cancelled state with the time of leaving");
  }
  // Перезапуск сервера: незавершённое ожидание считается неотвеченным.
  {
    DeviceDBManager db(path.string());
    const auto host = db.AddDevice("", "").device_id;
    auto pass = MakePass("c3", "CONSENT4", Now() + 120);
    pass.consent_required = true;
    db.StoreServicePass(host, pass, 10);
    db.ClaimServicePassForConsent(host, "c3");
  }
  {
    DeviceDBManager db(path.string());
    auto state = db.ReadServicePassState("c3");
    Expect(state && state->state == "consent_timeout" && state->decided_at > 0,
           "pending consent becomes timeout after a restart");
    state = db.ReadServicePassState("c1");
    Expect(state && state->state == "consent_allowed", "decisions survive a restart");
  }
  RemoveDb(path);
}

// Таблица пропусков старого вида (без полей согласия) дополняется при запуске.
void TestMigration() {
  const auto path = TempDb("migration");
  {
    sqlite3* raw = nullptr;
    Expect(sqlite3_open(path.string().c_str(), &raw) == SQLITE_OK, "old database opens");
    const auto expires = std::to_string(Now() + 120);
    const std::string sql =
        "CREATE TABLE service_passes(id TEXT PRIMARY KEY, device_id TEXT NOT NULL,"
        "expires_at INTEGER NOT NULL, salt TEXT NOT NULL, hash TEXT NOT NULL,"
        "used_at INTEGER, created_at INTEGER NOT NULL);"
        "INSERT INTO service_passes VALUES('legacy','42'," + expires + ",'s','h',NULL,1);";
    Expect(sqlite3_exec(raw, sql.c_str(), nullptr, nullptr, nullptr) == SQLITE_OK,
           "old service pass table is created");
    sqlite3_close(raw);
  }
  for (int i = 0; i < 2; ++i) {
    DeviceDBManager db(path.string());
    auto state = db.ReadServicePassState("legacy");
    Expect(state && state->state == "issued", "old pass is issued after migration");
    const auto host = db.AddDevice("", "").device_id;
    auto pass = MakePass("new" + std::to_string(i), "MIGRATE2", Now() + 120);
    pass.consent_required = true;
    pass.engineer = "Инженер";
    Expect(db.StoreServicePass(host, pass, 10) == DeviceDBManager::ServicePassStore::Stored,
           "consent pass is stored after migration (repeatable)");
    auto read = db.ReadServicePasses(host, 10);
    Expect(!read.empty() && read[0].consent_required && read[0].engineer == "Инженер",
           "consent fields work after migration");
  }
  RemoveDb(path);
}

struct JoinFixture {
  std::filesystem::path path = TempDb("join");
  std::unique_ptr<DeviceDBManager> db = std::make_unique<DeviceDBManager>(path.string());
  std::shared_ptr<TransmissionManager> transmission = std::make_shared<TransmissionManager>();
  std::unique_ptr<SignalNegotiation> negotiation =
      std::make_unique<SignalNegotiation>(transmission, db.get());
  std::vector<std::pair<std::shared_ptr<void>, json>> sent;
  std::vector<std::shared_ptr<int>> connections;
  DeviceCredential host;
  std::shared_ptr<int> host_connection;

  JoinFixture() {
    negotiation->SetSendMsgCallback([this](websocketpp::connection_hdl hdl, json message) {
      sent.emplace_back(hdl.lock(), std::move(message));
    });
    host = db->AddDevice("", "");
    host_connection = Connect();
    negotiation->login_user(Handle(host_connection),
                            {{"type", "login"}, {"user_id", host.device_id + "@" + host.password}});
    sent.clear();
  }
  ~JoinFixture() {
    negotiation.reset();
    db.reset();
    RemoveDb(path);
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
  void Join(const std::shared_ptr<int>& controller, const std::string& user_id,
            const std::string& code, const SignalNegotiation::CredentialDispatch& dispatch = {}) {
    negotiation->join_transmission(
        Handle(controller),
        {{"type", "join_transmission"}, {"user_id", user_id},
         {"transmission_id", host.device_id + "@invite:" + code}},
        "198.51.100.7", dispatch);
  }
  // Ответ, отправленный этому соединению последним.
  json LastTo(const std::shared_ptr<int>& connection) const {
    for (auto it = sent.rbegin(); it != sent.rend(); ++it)
      if (it->first == connection) return it->second;
    return json::object();
  }
  // Успешный вход: инженер в комнате ПК (сообщение об успехе уходит самому ПК).
  bool Joined(const std::shared_ptr<int>& controller) const {
    return transmission->IsConnectionInTransmission(Handle(controller), host.device_id);
  }
  bool HostGotInviteNotice() const {
    for (const auto& [connection, message] : sent)
      if (connection == host_connection && message.value("type", "") == "device_invite")
        return true;
    return false;
  }
};

void TestJoinWithServicePass() {
  JoinFixture f;
  Expect(f.transmission->GetHostIdOfTransmission(f.host.device_id) == f.host.device_id,
         "host is online in its own room");
  f.db->StoreServicePass(f.host.device_id, MakePass("svc-1", "SVC2CODE", Now() + 120), 10);

  auto first = f.Controller("C-engineer-1");
  f.Join(first, "C-engineer-1", "SVC2CODE");
  Expect(f.Joined(first), "service pass admits the engineer");
  Expect(!f.HostGotInviteNotice(), "PC user is not notified about service passes");
  Expect(f.db->ReadServicePasses(f.host.device_id, 10).empty(), "used service pass is consumed");

  auto second = f.Controller("C-engineer-2");
  f.Join(second, "C-engineer-2", "SVC2CODE");
  Expect(!f.Joined(second) && f.LastTo(second).value("status", "") == "failed",
         "service pass works only once");

  auto wrong = f.Controller("C-engineer-3");
  f.db->StoreServicePass(f.host.device_id, MakePass("svc-2", "RIGHTONE", Now() + 120), 10);
  f.Join(wrong, "C-engineer-3", "WRONGONE");
  Expect(f.LastTo(wrong).value("error_code", "") == "AUTHENTICATION_FAILED",
         "wrong code is rejected");
  Expect(f.db->ReadServicePasses(f.host.device_id, 10).size() == 1,
         "failed attempt does not consume the pass");
}

void TestUserInviteStillWorks() {
  JoinFixture f;
  f.db->StoreServicePass(f.host.device_id, MakePass("svc", "SERVICE2", Now() + 120), 10);
  DeviceDBManager::Invite invite{"user", "timed", Now() + 600, *DevicePassword::Hash("USERS234"), -1};
  f.db->StoreInvite(f.host.device_id, invite);

  auto controller = f.Controller("C-friend");
  f.Join(controller, "C-friend", "USERS234");
  Expect(f.Joined(controller), "user invite works alongside service passes");
  Expect(f.db->ReadServicePasses(f.host.device_id, 10).size() == 1,
         "user invite does not consume service passes");
  const auto stored = f.db->ReadInvite(f.host.device_id);
  Expect(stored && stored->id == "user", "timed user invite stays in place");
}

void TestConcurrentUseAdmitsOnlyOne() {
  JoinFixture f;
  f.db->StoreServicePass(f.host.device_id, MakePass("race", "RACE2345", Now() + 120), 10);
  // Обе проверки хеша завершаются раньше, чем любая попытка гашения.
  std::vector<SignalNegotiation::CredentialWork> queued;
  auto dispatch = [&](SignalNegotiation::CredentialWork work, std::function<int()>,
                      std::function<void()>) {
    queued.push_back(std::move(work));
    return true;
  };
  auto a = f.Controller("C-race-a");
  auto b = f.Controller("C-race-b");
  f.Join(a, "C-race-a", "RACE2345", dispatch);
  f.Join(b, "C-race-b", "RACE2345", dispatch);
  Expect(queued.size() == 2, "both joins wait for the credential worker");
  std::vector<std::function<void()>> completions;
  for (auto& work : queued) completions.push_back(work());
  for (auto& complete : completions) complete();
  const int admitted = f.Joined(a) + f.Joined(b);
  Expect(admitted == 1, "two simultaneous joins with one pass admit exactly one");
}
}  // namespace

int main() {
  TestGeneratedCode();
  TestStorage();
  TestCleanEngineerName();
  TestConsentStorage();
  TestMigration();
  TestJoinWithServicePass();
  TestUserInviteStillWorks();
  TestConcurrentUseAdmitsOnlyOne();
  if (failures > 0) {
    std::cerr << failures << " failure(s)" << std::endl;
    return 1;
  }
  std::cout << "service_pass_test: OK" << std::endl;
  return 0;
}
