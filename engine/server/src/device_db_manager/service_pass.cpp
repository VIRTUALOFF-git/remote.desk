// Служебные одноразовые пропуска на подключение к ПК (выдаёт remote-service).
#include "device_db_manager.h"

#include <cstdint>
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

// Длина последовательности UTF-8 по первому байту; 0 — байт не может начинать символ.
size_t Utf8Length(unsigned char lead) {
  if (lead < 0x80) return 1;
  if (lead >= 0xC2 && lead <= 0xDF) return 2;
  if (lead >= 0xE0 && lead <= 0xEF) return 3;
  if (lead >= 0xF0 && lead <= 0xF4) return 4;
  return 0;
}

constexpr uint32_t kBrokenUtf8 = 0xFFFFFFFF;

uint32_t DecodeUtf8(const std::string& text, size_t at, size_t length) {
  const unsigned mask = length == 1 ? 0x7F : (0xFF >> (length + 1));
  uint32_t point = static_cast<unsigned char>(text[at]) & mask;
  for (size_t i = 1; i < length; ++i) {
    const auto byte = static_cast<unsigned char>(text[at + i]);
    if ((byte & 0xC0) != 0x80) return kBrokenUtf8;
    point = (point << 6) | (byte & 0x3F);
  }
  // Слишком длинная запись, суррогаты и значения за пределом Unicode — брак.
  static constexpr uint32_t kMinimum[] = {0, 0, 0x80, 0x800, 0x10000};
  if (point < kMinimum[length] || point > 0x10FFFF || (point >= 0xD800 && point <= 0xDFFF))
    return kBrokenUtf8;
  return point;
}

// Управляющие символы, знаки нулевой ширины и смены направления (ими можно
// подменить вид имени). Тот же набор, что в окне согласия программы на ПК.
bool IsHiddenCharacter(uint32_t point) {
  return point < 0x20 || (point >= 0x7F && point <= 0x9F) ||
         (point >= 0x200B && point <= 0x200F) || (point >= 0x202A && point <= 0x202E) ||
         point == 0x2060 || (point >= 0x2066 && point <= 0x2069) ||
         point == 0x061C || point == 0xFEFF;
}

// Пробелы (и переносы строк, табуляция) схлопываются в один обычный пробел.
bool IsSpaceCharacter(uint32_t point) {
  return point == ' ' || point == '\t' || point == '\n' || point == '\r' || point == 0xA0 ||
         (point >= 0x2000 && point <= 0x200A) || point == 0x2028 || point == 0x2029 ||
         point == 0x3000;
}
}  // namespace

// Как в программе на ПК: пробелы схлопываются, по краям обрезаются; обрезка —
// по kMaxEngineerNameLength символов на границе UTF-8, без пробела в конце.
std::string DeviceDBManager::CleanEngineerName(const std::string& name) {
  std::string cleaned;
  size_t characters = 0;
  bool pending_space = false;
  for (size_t at = 0; at < name.size() && characters < kMaxEngineerNameLength;) {
    const size_t length = Utf8Length(static_cast<unsigned char>(name[at]));
    const uint32_t point = length == 0 || at + length > name.size()
                               ? kBrokenUtf8 : DecodeUtf8(name, at, length);
    if (point == kBrokenUtf8) {
      ++at;  // Битый байт пропускаем.
      continue;
    }
    const size_t start = at;
    at += length;
    if (IsSpaceCharacter(point)) {
      pending_space = !cleaned.empty();
      continue;
    }
    if (IsHiddenCharacter(point)) continue;
    if (pending_space) {
      if (characters + 1 >= kMaxEngineerNameLength) break;
      cleaned += ' ';
      ++characters;
      pending_space = false;
    }
    cleaned.append(name, start, length);
    ++characters;
  }
  return cleaned;
}

DeviceDBManager::ServicePassStore DeviceDBManager::StoreServicePass(
    const std::string& device, const ServicePass& pass, int max_active) {
  std::lock_guard lock(db_mutex_);
  CleanupServicePasses();
  // Одна команда: ПК должен существовать, а действующих пропусков — меньше
  // предела (каждый действующий пропуск — ещё одна проверка хеша при входе).
  auto stmt = Prepare(db_,
      "INSERT INTO service_passes(id,device_id,expires_at,salt,hash,used_at,created_at,"
      "consent_required,engineer,state,decided_at) "
      "SELECT ?2,device_id,?3,?4,?5,NULL,unixepoch(),?7,?8,'issued',0 FROM devices "
      "WHERE device_id=?1 "
      "AND (SELECT count(*) FROM service_passes WHERE device_id=?1 AND used_at IS NULL "
      "AND expires_at>unixepoch())<?6;");
  if (!stmt) return ServicePassStore::Failed;
  Bind(stmt.get(), 1, device);
  Bind(stmt.get(), 2, pass.id);
  sqlite3_bind_int64(stmt.get(), 3, pass.expires_at);
  Bind(stmt.get(), 4, pass.verifier.salt);
  Bind(stmt.get(), 5, pass.verifier.hash);
  sqlite3_bind_int(stmt.get(), 6, max_active);
  sqlite3_bind_int(stmt.get(), 7, pass.consent_required ? 1 : 0);
  Bind(stmt.get(), 8, CleanEngineerName(pass.engineer));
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
      "SELECT id,expires_at,salt,hash,consent_required,engineer FROM service_passes "
      "WHERE device_id=? AND state='issued' AND used_at IS NULL AND expires_at>unixepoch() "
      "ORDER BY created_at DESC, rowid DESC LIMIT ?;");
  if (!stmt) return passes;
  Bind(stmt.get(), 1, device);
  sqlite3_bind_int(stmt.get(), 2, limit);
  while (sqlite3_step(stmt.get()) == SQLITE_ROW) {
    passes.push_back({Text(stmt.get(), 0), sqlite3_column_int64(stmt.get(), 1),
                      {Text(stmt.get(), 2), Text(stmt.get(), 3)},
                      sqlite3_column_int(stmt.get(), 4) != 0, Text(stmt.get(), 5)});
  }
  return passes;
}

bool DeviceDBManager::UseServicePass(const std::string& device,
                                     const std::string& id) {
  std::lock_guard lock(db_mutex_);
  auto stmt = Prepare(db_,
      "UPDATE service_passes SET used_at=unixepoch(),state='used',decided_at=unixepoch() "
      "WHERE device_id=? AND id=? AND state='issued' AND used_at IS NULL "
      "AND expires_at>unixepoch();");
  if (!stmt) return false;
  Bind(stmt.get(), 1, device);
  Bind(stmt.get(), 2, id);
  return sqlite3_step(stmt.get()) == SQLITE_DONE && sqlite3_changes(db_) == 1;
}

bool DeviceDBManager::ClaimServicePassForConsent(const std::string& device,
                                                 const std::string& id) {
  std::lock_guard lock(db_mutex_);
  auto stmt = Prepare(db_,
      "UPDATE service_passes SET state='consent_pending' WHERE device_id=? AND id=? "
      "AND state='issued' AND consent_required=1 AND used_at IS NULL "
      "AND expires_at>unixepoch();");
  if (!stmt) return false;
  Bind(stmt.get(), 1, device);
  Bind(stmt.get(), 2, id);
  return sqlite3_step(stmt.get()) == SQLITE_DONE && sqlite3_changes(db_) == 1;
}

bool DeviceDBManager::FinishServicePass(const std::string& device, const std::string& id,
                                        const std::string& from_state,
                                        const std::string& to_state) {
  std::lock_guard lock(db_mutex_);
  // Срок проверяется только у выданного пропуска: ожидание согласия уже
  // заняло пропуск и может закончиться позже его срока.
  auto stmt = Prepare(db_,
      "UPDATE service_passes SET state=?4,used_at=unixepoch(),"
      "decided_at=CASE WHEN ?4='expired' THEN 0 ELSE unixepoch() END "
      "WHERE device_id=?1 AND id=?2 AND state=?3 AND used_at IS NULL "
      "AND (?3<>'issued' OR expires_at>unixepoch());");
  if (!stmt) return false;
  Bind(stmt.get(), 1, device);
  Bind(stmt.get(), 2, id);
  Bind(stmt.get(), 3, from_state);
  Bind(stmt.get(), 4, to_state);
  return sqlite3_step(stmt.get()) == SQLITE_DONE && sqlite3_changes(db_) == 1;
}

std::optional<DeviceDBManager::ServicePassState> DeviceDBManager::ReadServicePassState(
    const std::string& id) {
  std::lock_guard lock(db_mutex_);
  auto stmt = Prepare(db_,
      "SELECT CASE WHEN state='issued' AND expires_at<=unixepoch() THEN 'expired' "
      "ELSE state END, decided_at FROM service_passes WHERE id=?;");
  if (!stmt) return std::nullopt;
  Bind(stmt.get(), 1, id);
  if (sqlite3_step(stmt.get()) != SQLITE_ROW) return std::nullopt;
  return ServicePassState{Text(stmt.get(), 0), sqlite3_column_int64(stmt.get(), 1)};
}

// Строка живёт не меньше 15 минут после срока пропуска и после итога:
// remote-service успевает забрать итог согласия. Идущее ожидание не трогаем.
int DeviceDBManager::CleanupServicePasses() {
  std::lock_guard lock(db_mutex_);
  auto stmt = Prepare(db_,
      "DELETE FROM service_passes WHERE state<>'consent_pending' AND "
      "max(expires_at,COALESCE(used_at,0),decided_at)+?<=unixepoch();");
  if (!stmt) return -1;
  sqlite3_bind_int64(stmt.get(), 1, kServicePassResultSeconds);
  if (sqlite3_step(stmt.get()) != SQLITE_DONE) return -1;
  return sqlite3_changes(db_);
}
