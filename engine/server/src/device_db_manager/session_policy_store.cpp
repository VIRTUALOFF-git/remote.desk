// VIRTUALOFF: запрет файлов по ПК, умение программы его исполнять и прерывания
// сеансов пользователем ПК (docs/specs/2026-12-24-session-plaque.md).
#include <memory>

#include "device_db_manager.h"

namespace {
using Statement = std::unique_ptr<sqlite3_stmt, decltype(&sqlite3_finalize)>;

Statement Prepare(sqlite3* db, const char* sql) {
  sqlite3_stmt* stmt = nullptr;
  if (db) sqlite3_prepare_v2(db, sql, -1, &stmt, nullptr);
  return Statement(stmt, sqlite3_finalize);
}

void Bind(sqlite3_stmt* stmt, int index, const std::string& text) {
  sqlite3_bind_text(stmt, index, text.c_str(), -1, SQLITE_TRANSIENT);
}

std::string Text(sqlite3_stmt* stmt, int column) {
  const auto* text = sqlite3_column_text(stmt, column);
  return text ? reinterpret_cast<const char*>(text) : "";
}

bool RunForDevice(sqlite3* db, const char* sql, const std::string& device) {
  auto stmt = Prepare(db, sql);
  if (!stmt) return false;
  Bind(stmt.get(), 1, device);
  return sqlite3_step(stmt.get()) == SQLITE_DONE;
}
}  // namespace

std::optional<std::set<std::string>> DeviceDBManager::ReplaceFileBans(
    const std::set<std::string>& devices) {
  std::lock_guard lock(db_mutex_);
  if (!db_ || sqlite3_exec(db_, "BEGIN IMMEDIATE;", nullptr, nullptr, nullptr) != SQLITE_OK)
    return std::nullopt;
  const auto rollback = [&]() -> std::optional<std::set<std::string>> {
    sqlite3_exec(db_, "ROLLBACK;", nullptr, nullptr, nullptr);
    return std::nullopt;
  };
  std::set<std::string> before, changed;
  {
    auto stmt = Prepare(db_, "SELECT device_id FROM device_file_bans;");
    if (!stmt) return rollback();
    int step;
    while ((step = sqlite3_step(stmt.get())) == SQLITE_ROW) before.insert(Text(stmt.get(), 0));
    if (step != SQLITE_DONE) return rollback();
  }
  for (const auto& device : before) {
    if (devices.count(device)) continue;
    if (!RunForDevice(db_, "DELETE FROM device_file_bans WHERE device_id=?;", device))
      return rollback();
    changed.insert(device);
  }
  for (const auto& device : devices) {
    if (before.count(device)) continue;
    if (!RunForDevice(db_, "INSERT INTO device_file_bans(device_id) VALUES(?);", device))
      return rollback();
    changed.insert(device);
  }
  if (sqlite3_exec(db_, "COMMIT;", nullptr, nullptr, nullptr) != SQLITE_OK) return rollback();
  return changed;
}

bool DeviceDBManager::FilesDenied(const std::string& device) {
  std::lock_guard lock(db_mutex_);
  auto stmt = Prepare(db_, "SELECT 1 FROM device_file_bans WHERE device_id=?;");
  if (!stmt) return false;
  Bind(stmt.get(), 1, device);
  return sqlite3_step(stmt.get()) == SQLITE_ROW;
}

bool DeviceDBManager::SetPolicyProgram(const std::string& device, bool supported) {
  std::lock_guard lock(db_mutex_);
  return RunForDevice(db_,
      supported ? "INSERT OR IGNORE INTO device_policy_programs(device_id) VALUES(?);"
                : "DELETE FROM device_policy_programs WHERE device_id=?;",
      device);
}

bool DeviceDBManager::HasPolicyProgram(const std::string& device) {
  std::lock_guard lock(db_mutex_);
  auto stmt = Prepare(db_, "SELECT 1 FROM device_policy_programs WHERE device_id=?;");
  if (!stmt) return false;
  Bind(stmt.get(), 1, device);
  return sqlite3_step(stmt.get()) == SQLITE_ROW;
}

bool DeviceDBManager::RecordInterrupt(const std::string& device, const std::string& id,
                                      int64_t at_ms) {
  std::lock_guard lock(db_mutex_);
  auto stmt = Prepare(db_,
      "INSERT INTO session_interrupts(device_id,id,at_ms) VALUES(?1,?2,?3) "
      "ON CONFLICT(device_id) DO UPDATE SET id=excluded.id,at_ms=excluded.at_ms;");
  if (!stmt) return false;
  Bind(stmt.get(), 1, device);
  Bind(stmt.get(), 2, id);
  sqlite3_bind_int64(stmt.get(), 3, at_ms);
  const bool saved = sqlite3_step(stmt.get()) == SQLITE_DONE;
  // Старое убираем здесь: читает прерывания соединение с базой только для чтения.
  if (auto old = Prepare(db_, "DELETE FROM session_interrupts WHERE at_ms<?;")) {
    sqlite3_bind_int64(old.get(), 1, at_ms - kInterruptKeptMs);
    sqlite3_step(old.get());
  }
  return saved;
}

std::vector<DeviceDBManager::SessionInterrupt> DeviceDBManager::ReadInterrupts(int64_t since_ms) {
  std::lock_guard lock(db_mutex_);
  std::vector<SessionInterrupt> result;
  auto stmt = Prepare(db_,
      "SELECT id,device_id,at_ms FROM session_interrupts WHERE at_ms>=? "
      "ORDER BY at_ms DESC LIMIT 1000;");
  if (!stmt) return result;
  sqlite3_bind_int64(stmt.get(), 1, since_ms);
  while (sqlite3_step(stmt.get()) == SQLITE_ROW)
    result.push_back({Text(stmt.get(), 0), Text(stmt.get(), 1), sqlite3_column_int64(stmt.get(), 2)});
  return result;
}
