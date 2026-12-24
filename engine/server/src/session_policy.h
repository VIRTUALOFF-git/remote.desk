// VIRTUALOFF: сообщения о правилах сеанса (docs/specs/2026-12-24-session-plaque.md).
#ifndef _SESSION_POLICY_H_
#define _SESSION_POLICY_H_

#include <nlohmann/json.hpp>
#include <string>

namespace session_policy {
// Программе на ПК: можно ли передавать файлы.
inline nlohmann::json HostMessage(bool files) {
  return {{"type", "session_policy"}, {"files", files}};
}
// Просмотрщику; enforced — программа на ПК умеет запрещать.
inline nlohmann::json GuestMessage(const std::string& transmission_id, bool files,
                                   bool enforced) {
  return {{"type", "session_policy"}, {"transmission_id", transmission_id},
          {"files", files}, {"enforced", enforced}};
}
}  // namespace session_policy

#endif
