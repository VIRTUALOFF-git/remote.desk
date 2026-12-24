// VIRTUALOFF: согласие пользователя ПК на вход инженера по служебному пропуску.
// Схема — docs/specs/2026-12-16-connect-consent.md. Все функции работают на
// рабочем потоке приложения; ожидание не блокирует поток: ответ ПК приходит
// отдельным сообщением, срок проверяет TickConsents по таймеру сервера.
#include <openssl/rand.h>

#include <utility>
#include <vector>

#include "log.h"
#include "signal_negotiation.h"

namespace {
constexpr char kConsentCapability[] = "connect_consent";
constexpr char kPolicyCapability[] = "session_policy";
constexpr char kConsentCompany[] = "VIRTUAL OFFICE";
constexpr int kConsentTimeoutSeconds = 30;

std::string RandomRequestId() {
  unsigned char bytes[16];
  if (RAND_bytes(bytes, sizeof(bytes)) != 1) return "";
  constexpr char digits[] = "0123456789abcdef";
  std::string id;
  for (unsigned char byte : bytes) {
    id += digits[byte >> 4];
    id += digits[byte & 15];
  }
  return id;
}

bool SameConnection(websocketpp::connection_hdl a, websocketpp::connection_hdl b) {
  return !a.owner_before(b) && !b.owner_before(a);
}

json CancelMessage(const std::string& request_id) {
  return {{"type", "connect_consent"}, {"action", "cancel"}, {"request_id", request_id}};
}
}  // namespace

void SignalNegotiation::RememberCapabilities(websocketpp::connection_hdl hdl,
                                             const json& request) {
  const auto capabilities = request.find("capabilities");
  if (capabilities == request.end() || !capabilities->is_array()) return;
  for (const auto& capability : *capabilities) {
    if (!capability.is_string()) continue;
    const auto& name = capability.get_ref<const std::string&>();
    if (name == kConsentCapability) consent_hosts_.insert(hdl);
    if (name == kPolicyCapability) policy_hosts_.insert(hdl);
  }
}

// Повтор того же входа (тот же request_id) во время ожидания — снова «ждём».
bool SignalNegotiation::ResumeConsentWait(websocketpp::connection_hdl guest,
                                          const std::string& device,
                                          const std::string& join_request_id) {
  if (join_request_id.empty()) return false;
  for (const auto& [id, request] : consent_requests_) {
    if (request.device == device && request.join_request_id == join_request_id &&
        SameConnection(request.guest, guest)) {
      send_msg_(guest, {{"type", "join_delivery"}, {"status", "waiting_consent"},
                        {"request_id", join_request_id}, {"transmission_id", device}});
      return true;
    }
  }
  return false;
}

void SignalNegotiation::AskConsent(websocketpp::connection_hdl guest, const std::string& device,
                                   const std::string& guest_id,
                                   const std::string& join_request_id,
                                   const DeviceDBManager::Invite& pass, json failure) {
  const auto host_id = transmission_manager_->GetHostIdOfTransmission(device);
  const auto host = transmission_manager_->GetWsHandle(host_id);
  if (host_id.empty() || host.expired()) {
    // Как при обычном входе: ПК не в сети, пропуск не тратится.
    AdmitGuest(guest, device, guest_id, join_request_id, true, std::move(failure),
               pass, false);
    return;
  }
  // Пропуск успели погасить другим входом — как неверный код.
  const auto reject = [&] {
    failure["error_code"] = "AUTHENTICATION_FAILED";
    failure["reason"] = "Incorrect password";
    send_msg_(guest, failure);
  };
  if (!consent_hosts_.count(host)) {
    if (!device_db_manager_->FinishServicePass(device, pass.id, "issued", "consent_unsupported"))
      return reject();
    LOG_INFO("Service pass [{}] for device [{}]: PC program cannot ask for consent", pass.id,
             device);
    failure["reason"] = "consent_unsupported";
    send_msg_(guest, std::move(failure));
    return;
  }
  const auto request_id = RandomRequestId();
  if (request_id.empty() || !device_db_manager_->ClaimServicePassForConsent(device, pass.id))
    return reject();
  consent_requests_[request_id] = ConsentRequest{
      device, pass.id, guest_id, join_request_id, pass.engineer, guest, host, failure,
      std::chrono::steady_clock::now() + std::chrono::seconds(kConsentTimeoutSeconds)};
  LOG_INFO("Service pass [{}] for device [{}]: asking PC user to allow [{}]", pass.id, device,
           guest_id);
  send_msg_(host, {{"type", "connect_consent"}, {"action", "request"},
                   {"request_id", request_id}, {"engineer", pass.engineer},
                   {"company", kConsentCompany}, {"timeout_seconds", kConsentTimeoutSeconds}});
  json waiting = {{"type", "join_delivery"}, {"status", "waiting_consent"},
                  {"transmission_id", device}};
  if (!join_request_id.empty()) waiting["request_id"] = join_request_id;
  send_msg_(guest, std::move(waiting));
}

void SignalNegotiation::SendConsentFailure(const ConsentRequest& request, const char* reason) {
  if (request.guest.expired() || transmission_manager_->GetUserId(request.guest) != request.guest_id)
    return;
  auto failure = request.failure;
  failure["reason"] = reason;
  send_msg_(request.guest, std::move(failure));
}

bool SignalNegotiation::connect_consent(websocketpp::connection_hdl hdl, const json& j) {
  const auto field = [&j](const char* key) {
    const auto it = j.find(key);
    return it != j.end() && it->is_string() ? it->get<std::string>() : std::string();
  };
  const auto action = field("action"), request_id = field("request_id"),
             decision = field("decision");
  if (action != "reply" || (decision != "allow" && decision != "deny")) return false;
  const auto it = consent_requests_.find(request_id);
  if (it == consent_requests_.end() || !SameConnection(it->second.host, hdl) ||
      transmission_manager_->GetUserId(hdl) != it->second.device) {
    LOG_WARN("Ignore connect_consent reply outside a live request");
    return false;
  }
  const auto request = std::move(it->second);
  consent_requests_.erase(it);

  const bool guest_here = !request.guest.expired() &&
      transmission_manager_->GetUserId(request.guest) == request.guest_id;
  // Инженер ушёл, а ПК ответил раньше, чем сервер это заметил, — тоже отмена.
  const auto state = !guest_here ? "consent_cancelled"
                     : decision == "allow" ? "consent_allowed" : "consent_denied";
  if (!device_db_manager_->FinishServicePass(request.device, request.pass_id, "consent_pending",
                                             state)) {
    LOG_WARN("Service pass [{}] for device [{}]: consent state was changed elsewhere",
             request.pass_id, request.device);
    return true;
  }
  LOG_INFO("Service pass [{}] for device [{}]: {}", request.pass_id, request.device, state);
  if (!guest_here) return true;
  if (decision == "deny") {
    SendConsentFailure(request, "consent_denied");
    return true;
  }
  // Разрешено: обычное продолжение входа; пропуск уже погашен решением.
  DeviceDBManager::Invite pass{request.pass_id, kServicePassMode, 0, {}, -1, true,
                               request.engineer};
  AdmitGuest(request.guest, request.device, request.guest_id, request.join_request_id, true,
             request.failure, pass, true);
  return true;
}

void SignalNegotiation::TickConsents(std::chrono::steady_clock::time_point now) {
  std::vector<std::string> expired;
  for (const auto& [id, request] : consent_requests_)
    if (request.deadline <= now) expired.push_back(id);
  for (const auto& id : expired) {
    const auto request = std::move(consent_requests_.at(id));
    consent_requests_.erase(id);
    if (device_db_manager_->FinishServicePass(request.device, request.pass_id, "consent_pending",
                                              "consent_timeout"))
      LOG_INFO("Service pass [{}] for device [{}]: consent_timeout", request.pass_id,
               request.device);
    send_msg_(request.host, CancelMessage(id));
    SendConsentFailure(request, "consent_timeout");
  }
}

// Ушёл подключающийся — ПК закрывает окно, итог consent_cancelled со временем
// ухода. Ушёл ПК — ждём срока (consent_timeout).
void SignalNegotiation::ForgetConsents(websocketpp::connection_hdl hdl) {
  consent_hosts_.erase(hdl);
  policy_hosts_.erase(hdl);
  for (auto it = consent_requests_.begin(); it != consent_requests_.end();) {
    if (!SameConnection(it->second.guest, hdl)) {
      ++it;
      continue;
    }
    const auto request = std::move(it->second);
    const auto id = it->first;
    it = consent_requests_.erase(it);
    device_db_manager_->FinishServicePass(request.device, request.pass_id, "consent_pending",
                                          "consent_cancelled");
    LOG_INFO("Service pass [{}] for device [{}]: engineer left before the answer",
             request.pass_id, request.device);
    send_msg_(request.host, CancelMessage(id));
  }
}
