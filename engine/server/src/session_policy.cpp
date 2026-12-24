// VIRTUALOFF: запрет файлов, имя инженера для плашки на ПК и «Прервать».
// Схема — docs/specs/2026-12-24-session-plaque.md. Всё — на рабочем потоке приложения.
#include "session_policy.h"

#include <openssl/rand.h>

#include <chrono>

#include "log.h"
#include "signal_negotiation.h"

namespace {
std::string RandomId() {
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
}  // namespace

void SignalNegotiation::StartHostPolicy(websocketpp::connection_hdl hdl,
                                        const std::string& device) {
  const bool supported = policy_hosts_.count(hdl) != 0;
  if (!device_db_manager_->SetPolicyProgram(device, supported))
    LOG_WARN("Cannot save session policy support of device [{}]", device);
  if (supported)
    send_msg_(hdl, session_policy::HostMessage(!device_db_manager_->FilesDenied(device)));
}

void SignalNegotiation::IntroduceGuest(websocketpp::connection_hdl host,
                                       const std::string& user_id, const std::string& engineer) {
  if (policy_hosts_.count(host))
    send_msg_(host, {{"type", "session_peer"}, {"user_id", user_id}, {"engineer", engineer}});
}

void SignalNegotiation::SendGuestPolicy(websocketpp::connection_hdl guest,
                                        websocketpp::connection_hdl host,
                                        const std::string& device) {
  send_msg_(guest, session_policy::GuestMessage(device, !device_db_manager_->FilesDenied(device),
                                                policy_hosts_.count(host) != 0));
}

bool SignalNegotiation::session_interrupt(websocketpp::connection_hdl hdl) {
  const auto device = transmission_manager_->GetUserId(hdl);
  if (device.empty() || !policy_hosts_.count(hdl) ||
      !transmission_manager_->IsHostOfTransmission(device, device)) {
    LOG_WARN("Ignore session_interrupt outside a PC connection");
    return false;
  }
  const auto now = std::chrono::duration_cast<std::chrono::milliseconds>(
      std::chrono::system_clock::now().time_since_epoch()).count();
  const auto id = RandomId();
  if (id.empty() || !device_db_manager_->RecordInterrupt(device, id, now))
    LOG_ERROR("Cannot save the interruption of sessions on device [{}]", device);
  for (const auto& user : transmission_manager_->GetAllUserIdOfTransmission(device)) {
    if (user == device) continue;
    const auto guest = transmission_manager_->GetWsHandle(user, device);
    if (!guest.expired())
      send_msg_(guest, {{"type", "session_interrupted"}, {"transmission_id", device}});
  }
  LOG_INFO("PC user interrupted all sessions on device [{}]", device);
  return true;
}
