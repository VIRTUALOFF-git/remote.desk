// Служебные одноразовые пропуска на подключение к ПК (выдаёт remote-service).
#include "device_db_manager.h"

#include <memory>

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
}  // namespace

DeviceDBManager::ServicePassStore DeviceDBManager::StoreServicePass(
    const std::string& device, const ServicePass& pass, int max_active) {
  std::lock_guard lock(db_mutex_);
  CleanupServicePasses();
  // Одна команда: ПК должен существовать, а действующих пропусков — меньше
  // предела (каждый действующий пропуск — ещё одна проверка хеша при входе).
  auto stmt = Prepare(db_,
      "INSERT INTO service_passes(id,device_id,expires_at,salt,hash,used_at,created_at) "
      "SELECT ?2,device_id,?3,?4,?5,NULL,unixepoch() FROM devices WHERE device_id=?1 "
      "AND (SELECT count(*) FROM service_passes WHERE device_id=?1 AND used_at IS NULL "
      "AND expires_at>unixepoch())<?6;");
  if (!stmt) return ServicePassStore::Failed;
  Bind(stmt.get(), 1, device);
  Bind(stmt.get(), 2, pass.id);
  sqlite3_bind_int64(stmt.get(), 3, pass.expires_at);
  Bind(stmt.get(), 4, pass.verifier.salt);
  Bind(stmt.get(), 5, pass.verifier.hash);
  sqlite3_bind_int(stmt.get(), 6, max_active);
  if (sqlite3_step(stmt.get()) != SQLITE_DONE) return ServicePassStore::Failed;
  if (sqlite3_changes(db_) == 1) return ServicePassStore::Stored;

  auto exists = Prepare(db_, "SELECT 1 FROM devices WHERE device_id=?;");
  if (!exists) return ServicePassStore::Failed;
  Bind(exists.get(), 1, device);
  const int step = sqlite3_step(exists.get());
  if (step == SQLITE_DONE) return ServicePassStore::UnknownDevice;
  return step == SQLITE_ROW ? ServicePassStore::TooMany : ServicePassStore::Failed;
}

std::vector<DeviceDBManager::ServicePass> DeviceDBManager::ReadServicePasses(
    const std::string& device, int limit) {
  std::lock_guard lock(db_mutex_);
  std::vector<ServicePass> passes;
  auto stmt = Prepare(db_,
      "SELECT id,expires_at,salt,hash FROM service_passes WHERE device_id=? "
      "AND used_at IS NULL AND expires_at>unixepoch() "
      "ORDER BY created_at DESC, rowid DESC LIMIT ?;");
  if (!stmt) return passes;
  Bind(stmt.get(), 1, device);
  sqlite3_bind_int(stmt.get(), 2, limit);
  while (sqlite3_step(stmt.get()) == SQLITE_ROW) {
    passes.push_back({Text(stmt.get(), 0), sqlite3_column_int64(stmt.get(), 1),
                      {Text(stmt.get(), 2), Text(stmt.get(), 3)}});
  }
  return passes;
}

bool DeviceDBManager::UseServicePass(const std::string& device,
                                     const std::string& id) {
  std::lock_guard lock(db_mutex_);
  auto stmt = Prepare(db_,
      "UPDATE service_passes SET used_at=unixepoch() WHERE device_id=? AND id=? "
      "AND used_at IS NULL AND expires_at>unixepoch();");
  if (!stmt) return false;
  Bind(stmt.get(), 1, device);
  Bind(stmt.get(), 2, id);
  return sqlite3_step(stmt.get()) == SQLITE_DONE && sqlite3_changes(db_) == 1;
}

// Погашенные строки живут до срока пропуска (не дольше 5 минут), затем удаляются.
int DeviceDBManager::CleanupServicePasses() {
  std::lock_guard lock(db_mutex_);
  auto stmt = Prepare(db_,
      "DELETE FROM service_passes WHERE expires_at<=unixepoch();");
  if (!stmt || sqlite3_step(stmt.get()) != SQLITE_DONE) return -1;
  return sqlite3_changes(db_);
}
