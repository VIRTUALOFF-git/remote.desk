/*
 * @Author: DI JUNKUN
 * @Date: 2025-06-19
 * Copyright (c) 2025 by DI JUNKUN, All Rights Reserved.
 */

#ifndef _DEVICE_DB_MANAGER_H_
#define _DEVICE_DB_MANAGER_H_

#include <sqlite3.h>

#include <chrono>
#include <cstddef>
#include <cstdint>
#include <memory>
#include <mutex>
#include <nlohmann/json.hpp>
#include <optional>
#include <set>
#include <string>
#include <utility>
#include <vector>

#include "device_password.h"
#include "session_routes.h"

struct DeviceCredential {
  std::string device_id;
  std::string password;
  bool update;
};

struct ReconnectCredential {
  std::string token;
  int64_t expires_at = 0;
};

struct OnlineDeviceInfo {
  std::string device_id;
  bool online = false;
  int64_t updated_at = 0;
  int64_t online_since = 0;
  int64_t online_duration_seconds = 0;
  int64_t current_control_seconds = 0;
  int64_t current_controlled_seconds = 0;
  int64_t active_control_count = 0;
  int64_t active_controlled_count = 0;
  std::vector<std::string> active_control_targets;
  std::vector<std::string> active_controlled_by;
  nlohmann::json control_routes = nlohmann::json::array();
  nlohmann::json controlled_by_routes = nlohmann::json::array();
  std::string client_version;
  std::string client_platform;
};

struct DevicePresenceCounts {
  int64_t all = 0;
  int64_t online = 0;
  int64_t offline = 0;
  int64_t active = 0;  // Distinct devices currently being controlled.
  int64_t web = 0;
  int64_t cli = 0;
};

struct DeviceClientFilterOptions {
  std::vector<std::string> platforms;
  std::vector<std::string> versions;
};

struct OnlineDurationStats {
  int64_t current_online_seconds = 0;
};

struct RemoteControlSessionInfo {
  std::string transmission_id;
  std::string host_id;
  std::vector<std::string> guest_ids;
  int64_t started_at = 0;
  nlohmann::json guest_routes = nlohmann::json::object();
};

struct RetentionCleanupResult {
  size_t devices = 0;
  size_t associations = 0;
  size_t credentials = 0;
  std::vector<std::string> device_ids;
  bool more = false;
};

class DeviceDBManager {
 public:
  enum class OpenMode { ReadWrite, ReadOnly };
  explicit DeviceDBManager(const std::string& db_path,
                           OpenMode mode = OpenMode::ReadWrite,
                           std::shared_ptr<SessionRoutes> routes =
                               std::make_shared<SessionRoutes>());
  ~DeviceDBManager();
  // Only the dedicated reader worker sets this; writers keep their existing
  // transaction behavior. SQLite's progress handler bounds expensive reads.
  void SetReadDeadline(std::chrono::steady_clock::time_point deadline);
  bool ClearReadDeadline();

  DeviceDBManager(const DeviceDBManager&) = delete;
  DeviceDBManager& operator=(const DeviceDBManager&) = delete;

  DeviceCredential AddDevice(const std::string& device_id,
                             const std::string& password);

  bool UpdatePassword(const std::string& device_id,
                      const std::string& new_password);

  int VerifyDevice(const std::string& device_id, const std::string& password);
  // Snapshot/compute/commit lets credential workers hash without holding the
  // SQLite mutex. The signaling worker rechecks identity before committing.
  struct Invite {
    std::string id, mode;
    int64_t expires_at;
    DevicePasswordRecord verifier;
    int remaining_uses = -1;
    // Только для служебного пропуска: спрашивать ли согласие у пользователя ПК.
    bool consent_required = false;
    std::string engineer;
  };
  bool StoreInvite(const std::string& device, const Invite& invite);
  std::optional<Invite> ReadInvite(const std::string& device);
  std::optional<int> UseInvite(const std::string& device, const Invite& invite);
  bool RevokeInvite(const std::string& device, const std::string& id);
  // Служебные пропуска для remote-service: отдельная таблица, несколько на ПК,
  // хранится только хеш кода. Пользователь ПК их не видит и не может отозвать.
  struct ServicePass {
    std::string id;
    int64_t expires_at = 0;
    DevicePasswordRecord verifier;
    bool consent_required = false;  // Спросить разрешение у пользователя ПК.
    std::string engineer;           // Имя инженера для окна на ПК (уже очищено).
  };
  // Состояние пропуска для remote-service: issued, used, expired (не
  // предъявили до срока), consent_pending, consent_allowed, consent_denied,
  // consent_timeout, consent_cancelled (инженер ушёл, не дождавшись ответа),
  // consent_unsupported. decided_at — 0, если итога нет.
  struct ServicePassState {
    std::string state;
    int64_t decided_at = 0;
  };
  // Итоги пропусков хранятся не меньше 15 минут после срока или решения.
  static constexpr int64_t kServicePassResultSeconds = 900;
  static constexpr size_t kMaxEngineerNameLength = 64;  // Символов, не байт.
  // Как программа на ПК: убирает управляющие символы, знаки нулевой ширины
  // и смены направления текста, схлопывает пробелы и обрезает края, затем
  // обрезает до kMaxEngineerNameLength символов по границе UTF-8.
  static std::string CleanEngineerName(const std::string& name);
  // Предел живых пропусков на один ПК — общий для выдачи и проверки при входе:
  // каждый живой пропуск — ещё одна проверка Argon2 при входе на этот ПК.
  static constexpr int kMaxActiveServicePasses = 10;
  enum class ServicePassStore { Stored, UnknownDevice, TooMany, Failed };
  ServicePassStore StoreServicePass(const std::string& device,
                                    const ServicePass& pass, int max_active);
  // Только действующие (не истёкшие и не погашенные), новые первыми.
  std::vector<ServicePass> ReadServicePasses(const std::string& device,
                                             int limit);
  // Гасит пропуск одной командой UPDATE: из двух одновременных входов
  // успех получает только один.
  bool UseServicePass(const std::string& device, const std::string& id);
  // Пропуск с согласием: выданный пропуск переходит в consent_pending (одной
  // командой; повторно предъявить его уже нельзя). false — уже не действует.
  bool ClaimServicePassForConsent(const std::string& device, const std::string& id);
  // Итог по пропуску: из issued (consent_unsupported) или из consent_pending
  // (consent_allowed/denied/timeout, consent_cancelled — подключающийся ушёл). Пропуск
  // гасится в любом случае. false — пропуск уже не в нужном состоянии.
  bool FinishServicePass(const std::string& device, const std::string& id,
                         const std::string& from_state, const std::string& to_state);
  std::optional<ServicePassState> ReadServicePassState(const std::string& id);
  // Удаляет пропуска, чьи срок и итог старше kServicePassResultSeconds;
  // возвращает число удалённых или -1.
  int CleanupServicePasses();
  // Правила сеанса (session_policy_store.cpp). Полный список ПК с запретом
  // файлов заменяется целиком; возвращает ПК, у которых запрет изменился.
  std::optional<std::set<std::string>> ReplaceFileBans(const std::set<std::string>& devices);
  bool FilesDenied(const std::string& device);
  // Умеет ли программа на ПК исполнять запрет — по её последнему входу.
  bool SetPolicyProgram(const std::string& device, bool supported);
  bool HasPolicyProgram(const std::string& device);
  // Последнее прерывание сеансов пользователем ПК.
  struct SessionInterrupt {
    std::string id, device_id;
    int64_t at_ms = 0;
  };
  bool RecordInterrupt(const std::string& device, const std::string& id, int64_t at_ms);
  static constexpr int64_t kInterruptKeptMs = 2LL * 24 * 3600 * 1000;
  // Не старше since_ms, новые первыми.
  std::vector<SessionInterrupt> ReadInterrupts(int64_t since_ms);
  std::optional<DevicePasswordRecord> ReadPassword(
      const std::string& device_id);
  bool CommitPassword(const std::string& device_id,
                      const DevicePasswordRecord& expected,
                      const DevicePasswordRecord& replacement);
  DeviceCredential RegisterDevice(const std::string& kind,
                                  const std::string& password,
                                  const DevicePasswordRecord& record,
                                  const std::string& login_public_key = "");
  // nullopt means unavailable/missing; an empty key is a legacy identity.
  // device_missing is true only when the lookup completed with no matching row.
  std::optional<std::string> ReadLoginPublicKey(const std::string& device_id,
                                                bool* device_missing = nullptr);
  // Call only after password verification; never replaces an existing binding.
  bool BindLoginPublicKey(const std::string& device_id,
                         const DevicePasswordRecord& verified,
                         const std::string& public_key);
  bool RemoveDevice(const std::string& device_id);
  // Only persistent device identities receive credentials. Store the digest,
  // never the bearer token; successful password login replaces the old token.
  std::optional<ReconnectCredential> IssueReconnectCredential(
      const std::string& device_id);
  std::optional<int64_t> VerifyReconnectCredential(
      const std::string& device_id, const std::string& token);
  bool RevokeReconnectCredential(const std::string& device_id);

  bool SetDeviceOnline(const std::string& device_id, bool online);
  bool UpdateDeviceClientInfo(const std::string& device_id,
                              const std::string& client_version,
                              const std::string& client_platform);
  bool RecordRuntimeHeartbeat();
  // Zero selects the environment default; nullopt means the read failed.
  nlohmann::json ReadRuntimeOverrides();
  bool WriteRuntimeOverrides(const nlohmann::json& overrides);
  int64_t CountExpiredDevices(int retention_days);
  std::optional<int> ReadConnectionLimit();
  bool WriteConnectionLimit(int limit);
  // Calendar-day controller counts, available only through the admin API.
  nlohmann::json GetDailyControllerStats();
  // Deletes expired offline identities, presence and associations together.
  // A device and its controller clone share the latest activity deadline.
  // Batches share the writer's transaction ordering with login/logout.
  RetentionCleanupResult CleanupExpiredDevices(int retention_days,
                                              size_t batch_size = 200);
  // Web/CLI identities last only for their connection. An optional exact ID
  // supports disconnect cleanup; batches drain old offline records. Neither
  // path removes daily activity or identities referenced by live sessions.
  RetentionCleanupResult CleanupTemporaryControllers(
      size_t batch_size = 200, const std::string& device_id = "");
  // Admin-only writer operation. All actions audit in the same transaction;
  // cleanup requires an unchanged preview and no online/recoverable sessions.
  nlohmann::json AdminDeviceData(const std::string& device_id,
      const std::string& action, const std::string& scope,
      const std::string& expected_revision, const std::string& actor,
      const std::string& request_ref);
  bool CleanupAdminDataAudit(int retention_days);
  nlohmann::json RiskRules();
  bool SetRiskRule(const std::string& scope, const std::string& target,
                   int64_t expires_at, const std::string& reason);
  bool DeleteRiskRule(const std::string& scope, const std::string& target);
  std::optional<int> PasswordRiskDelay(const std::string& source,
                                      const std::string& verified_controller);
  // A fresh join requests a new generation. Recovery confirms the existing one.
  bool StartRemoteControlSession(const std::string& transmission_id,
                                 const std::string& host_id,
                                 const std::string& guest_id,
                                 std::string* new_generation = nullptr);
  std::string SessionRouteGeneration(const std::string& transmission_id,
                                     const std::string& guest_id) const;
  void UpdateSessionRoute(const std::string& transmission_id,
                          const std::string& reporter, const std::string& peer,
                          const std::string& generation, const std::string& route);
  bool EndRemoteControlSession(const std::string& transmission_id,
                               const std::string& host_id,
                               const std::string& guest_id);
  bool EndRemoteControlTransmission(const std::string& transmission_id);
  int CountActiveRemoteControlConnections();
  int CountRemoteControlTransmissions(const std::string& search = "");
  std::vector<RemoteControlSessionInfo> ListRemoteControlSessions(
      size_t limit, size_t offset, const std::string& search = "");
  int GetOnlineDeviceCount();
  int CountOnlineDevices(const std::string& search = "");
  int CountDevicePresence(const std::string& search = "",
                          const std::string& filter = "all",
                          const std::string& kind = "pc",
                          const std::string& platform = "",
                          const std::string& version = "");
  DevicePresenceCounts CountDevicePresenceByFilters(
      const std::string& search = "", const std::string& kind = "pc",
      const std::string& platform = "", const std::string& version = "");
  DeviceClientFilterOptions ListDeviceClientFilterOptions(
      const std::string& kind = "pc");
  OnlineDurationStats GetOnlineDurationStats();
  std::vector<OnlineDeviceInfo> ListOnlineDevices();
  std::vector<OnlineDeviceInfo> ListOnlineDevices(
      size_t limit, size_t offset, const std::string& search);
  std::vector<OnlineDeviceInfo> ListDevicePresence(
      size_t limit, size_t offset, const std::string& search,
      const std::string& filter = "all",
      const std::string& sort = "status",
      const std::string& order = "desc", const std::string& kind = "pc",
      const std::string& platform = "", const std::string& version = "");
  std::vector<std::pair<std::string, bool>> BatchQueryOnline(
      const std::vector<std::string>& device_ids);
  bool SetUserDevices(const std::string& user_id,
                      const std::vector<std::string>& device_ids);
  std::vector<std::string> GetUserDevices(const std::string& user_id);

 private:
  void InitDB();
  std::string GenerateDeviceId();
  bool DeviceIdExists(const std::string& device_id);
  int64_t GetRuntimeLastSeen();
  void InitDailyControllerActivity();
  void RefreshDailyControllerActivity(int64_t now);
  void RecordDailyControllerActivity(int64_t now,
                                    const std::string& transmission_id = "",
                                    const std::string& guest_id = "");
  void UpdateDailyControllerKind(const std::string& device_id,
                                 const std::string& platform);

 private:
  std::chrono::steady_clock::time_point read_deadline_ = (std::chrono::steady_clock::time_point::max)();
  sqlite3* db_;
  std::shared_ptr<SessionRoutes> session_routes_;
  int64_t activity_day_ = 0;
  mutable std::recursive_mutex db_mutex_;
};

#endif  // _DEVICE_DB_MANAGER_H_
