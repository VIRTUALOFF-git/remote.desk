#include "runtime/session_notice.h"

#include <algorithm>
#include <cstdio>

#include <stream_names.h>

#include "runtime/connect_consent.h"

namespace virtualoff {
namespace session_notice {
namespace {

constexpr const char* kPolicyType = "session_policy";
constexpr const char* kPeerType = "session_peer";
constexpr const char* kCompany = "VIRTUAL OFFICE";
constexpr size_t kMaxUserId = 128;

std::string Field(const nlohmann::json& message, const char* key) {
  const auto found = message.find(key);
  return found != message.end() && found->is_string() ? found->get<std::string>() : std::string{};
}

std::string Elapsed(int64_t seconds) {
  seconds = std::max<int64_t>(0, seconds);
  char text[32];
  if (seconds >= 3600)
    std::snprintf(text, sizeof(text), "%lld:%02lld:%02lld", static_cast<long long>(seconds / 3600),
                  static_cast<long long>(seconds / 60 % 60), static_cast<long long>(seconds % 60));
  else
    std::snprintf(text, sizeof(text), "%lld:%02lld", static_cast<long long>(seconds / 60),
                  static_cast<long long>(seconds % 60));
  return text;
}

std::string GuestName(const Guest& guest, bool english) {
  if (!guest.engineer) return english ? "unknown" : "имя неизвестно";
  if (guest.engineer->empty()) return english ? "by ID and password" : "по ID и паролю";
  return *guest.engineer;
}

std::string Heading(const std::vector<Guest>& guests, bool english) {
  if (guests.size() == 1) {
    const auto& engineer = guests.front().engineer;
    if (!engineer) return english ? "Someone is connected to this computer" : "К компьютеру подключились";
    if (engineer->empty())
      return english ? "Connected by ID and password" : "Подключение по ID и паролю";
    return (english ? "Connected: " : "Идёт подключение: ") + *engineer;
  }
  std::string names;
  for (const auto& guest : guests) names += (names.empty() ? "" : ", ") + GuestName(guest, english);
  return (english ? "Connected: " : "Подключены: ") + names;
}

}  // namespace

void AdvertiseCapability(nlohmann::json& login) {
  if (!login.is_object()) return;
  auto& list = login["capabilities"];
  if (!list.is_array()) list = nlohmann::json::array();
  if (std::find(list.begin(), list.end(), kCapability) == list.end()) list.push_back(kCapability);
}

bool IsFileStream(std::string_view stream) {
  return stream == kFileStream || stream == kFileFeedbackStream || stream == kClipboardFilesStream;
}

bool IsFilePacket(std::string_view stream, std::string_view data) {
  if (IsFileStream(stream)) return true;
  // Окно файлов ходит по каналу управления; условие то же, что у его разборщика.
  if (data.find("file_browser") == std::string_view::npos) return false;
  const auto message = nlohmann::json::parse(data.begin(), data.end(), nullptr, false);
  return message.is_object() && Field(message, "type") == "file_browser";
}

std::string InterruptWire() { return nlohmann::json{{"type", kInterruptType}}.dump(); }

bool State::Receive(const nlohmann::json& message) {
  if (!message.is_object()) return false;
  const auto type = Field(message, "type");
  if (type == kPolicyType) {
    const auto files = message.find("files");
    if (files != message.end() && files->is_boolean())
      files_allowed_.store(files->get<bool>(), std::memory_order_release);
    return true;
  }
  if (type != kPeerType) return false;
  const auto user = Field(message, "user_id");
  const auto engineer = message.find("engineer");
  if (user.empty() || user.size() > kMaxUserId || engineer == message.end() ||
      !engineer->is_string())
    return true;
  std::lock_guard lock(mutex_);
  SetPeerLocked(user, connect_consent::SanitizeName(engineer->get<std::string>()));
  return true;
}

void State::SetPeerLocked(const std::string& user_id, const std::string& engineer) {
  std::erase_if(peers_, [&](const auto& peer) { return peer.first == user_id; });
  peers_.emplace_back(user_id, engineer);
  while (peers_.size() > kMaxPeers) peers_.pop_front();
}

std::optional<std::string> State::Engineer(const std::string& user_id) const {
  std::lock_guard lock(mutex_);
  for (const auto& [id, engineer] : peers_)
    if (id == user_id) return engineer;
  return std::nullopt;
}

nlohmann::json State::Export() const {
  auto peers = nlohmann::json::array();
  {
    std::lock_guard lock(mutex_);
    for (const auto& [id, engineer] : peers_) peers.push_back({{"id", id}, {"name", engineer}});
  }
  return {{"files", FilesAllowed()}, {"peers", std::move(peers)}};
}

void State::Import(const nlohmann::json& state) {
  if (!state.is_object()) return;
  const auto files = state.find("files");
  if (files != state.end() && files->is_boolean())
    files_allowed_.store(files->get<bool>(), std::memory_order_release);
  const auto peers = state.find("peers");
  if (peers == state.end() || !peers->is_array()) return;
  std::lock_guard lock(mutex_);
  peers_.clear();
  for (const auto& peer : *peers) {
    if (!peer.is_object()) continue;
    const auto id = Field(peer, "id");
    if (!id.empty()) SetPeerLocked(id, Field(peer, "name"));
  }
}

Texts Text(const View& view, bool english) {
  Texts text;
  text.interrupt = english ? "Disconnect" : "Прервать";
  text.confirm = english ? "Yes, disconnect" : "Да, прервать";
  text.cancel = english ? "No" : "Нет";
  switch (view.phase) {
    case Phase::hidden:
      break;
    case Phase::confirm:
      text.heading = english ? "Disconnect now?" : "Прервать подключение?";
      text.detail = english ? "Your screen will no longer be visible"
                            : "Ваш экран сразу перестанут видеть";
      break;
    case Phase::interrupted:
      text.heading = english ? "Disconnected" : "Подключение прервано";
      text.detail = english ? "Nobody can see your screen now" : "Ваш экран больше никто не видит";
      break;
    case Phase::compact:
      text.heading = view.guests.size() == 1 ? GuestName(view.guests.front(), english)
                                             : Heading(view.guests, english);
      text.heading += " · " + Elapsed(view.seconds);
      break;
    case Phase::active: {
      text.heading = Heading(view.guests, english);
      // Компания известна, только когда сервер назвал инженера.
      if (std::any_of(view.guests.begin(), view.guests.end(), [](const Guest& guest) {
            return guest.engineer && !guest.engineer->empty();
          }))
        text.detail = std::string(kCompany) + " · ";
      text.detail += Elapsed(view.seconds);
      if (!view.files_allowed)
        text.detail += english ? " · file transfer is off" : " · передача файлов запрещена";
      break;
    }
  }
  return text;
}

View Plaque::Update(std::vector<Guest> guests, bool files_allowed, Clock::time_point now) {
  std::vector<Present> next;
  for (auto& guest : guests) {
    const auto known = std::find_if(present_.begin(), present_.end(),
                                    [&](const Present& item) { return item.guest.id == guest.id; });
    next.push_back({std::move(guest), known == present_.end() ? now : known->since});
  }
  present_ = std::move(next);

  if (phase_ == Phase::interrupted) {
    // Подключился кто-то ещё или прежние так и не отключились — снова показываем сеанс.
    const bool newcomer = std::any_of(present_.begin(), present_.end(), [&](const Present& item) {
      return std::find(interrupted_.begin(), interrupted_.end(), item.guest.id) == interrupted_.end();
    });
    if (newcomer || now >= interrupted_until_) phase_ = Phase::hidden;
    // Ушедший и вернувшийся тем же номером — уже новое подключение.
    std::erase_if(interrupted_, [&](const std::string& id) {
      return std::none_of(present_.begin(), present_.end(),
                          [&](const Present& item) { return item.guest.id == id; });
    });
  }
  if (phase_ != Phase::interrupted) {
    if (present_.empty()) {
      phase_ = Phase::hidden;
      compact_ = false;  // Новый сеанс всегда начинается с полной плашки.
    } else if (phase_ != Phase::confirm) {
      phase_ = compact_ ? Phase::compact : Phase::active;
    }
  }

  View view;
  view.phase = phase_;
  view.files_allowed = files_allowed;
  auto first = now;
  for (const auto& item : present_) {
    view.guests.push_back(item.guest);
    first = std::min(first, item.since);
  }
  view.seconds = std::chrono::duration_cast<std::chrono::seconds>(now - first).count();
  return view;
}

void Plaque::ToggleCompact() {
  if (phase_ != Phase::active && phase_ != Phase::compact) return;
  compact_ = !compact_;
  phase_ = compact_ ? Phase::compact : Phase::active;
}

void Plaque::AskInterrupt() {
  if (phase_ == Phase::active) phase_ = Phase::confirm;
}

void Plaque::CancelInterrupt() {
  if (phase_ == Phase::confirm) phase_ = Phase::active;
}

std::vector<std::string> Plaque::ConfirmInterrupt(Clock::time_point now) {
  if (phase_ != Phase::confirm) return {};
  interrupted_.clear();
  for (const auto& item : present_) interrupted_.push_back(item.guest.id);
  phase_ = Phase::interrupted;
  interrupted_until_ = now + kInterruptedShown;
  return interrupted_;
}

}  // namespace session_notice
}  // namespace virtualoff
