// VIRTUALOFF: плашка «Идёт подключение» и запрет передачи файлов
// (docs/specs/2026-12-24-session-plaque.md). Здесь только логика без окон и сети:
// сведения от сервера соединения, состояние плашки и её тексты.

#ifndef _SESSION_NOTICE_H_
#define _SESSION_NOTICE_H_

#include <atomic>
#include <chrono>
#include <cstdint>
#include <deque>
#include <mutex>
#include <nlohmann/json.hpp>
#include <optional>
#include <string>
#include <string_view>
#include <utility>
#include <vector>

namespace virtualoff {
namespace session_notice {

// Поле `capabilities` в `login`: программа исполняет запрет файлов и умеет «Прервать».
inline constexpr const char* kCapability = "session_policy";
inline constexpr const char* kInterruptType = "session_interrupt";

void AdvertiseCapability(nlohmann::json& login);
// Каналы, по которым идут только файлы (содержимое, подтверждения, файлы буфера обмена).
bool IsFileStream(std::string_view stream);
// Файл или запрос окна файлов, пришедший по каналу управления. Текст буфера — не файл.
bool IsFilePacket(std::string_view stream, std::string_view data);
std::string InterruptWire();

// Что сообщил сервер: можно ли передавать файлы и кто подключается.
// Сообщения приходят из потока соединения, читают их поток интерфейса и потоки передачи.
class State {
 public:
  static constexpr size_t kMaxPeers = 64;

  // true — сообщение наше (даже испорченное): дальше его не разбирать.
  bool Receive(const nlohmann::json& message);
  bool FilesAllowed() const { return files_allowed_.load(std::memory_order_acquire); }
  // Имя инженера; "" — вход по ID и паролю; nullopt — сервер ничего не сообщал.
  std::optional<std::string> Engineer(const std::string& user_id) const;

  // Служба Windows передаёт сведения программе в сеансе пользователя.
  nlohmann::json Export() const;
  void Import(const nlohmann::json& state);

 private:
  void SetPeerLocked(const std::string& user_id, const std::string& engineer);
  std::atomic<bool> files_allowed_{true};
  mutable std::mutex mutex_;
  std::deque<std::pair<std::string, std::string>> peers_;  // Старые — в начале.
};

struct Guest {
  std::string id;
  std::optional<std::string> engineer;
  bool operator==(const Guest&) const = default;
};

enum class Phase { hidden, active, compact, confirm, interrupted };

struct View {
  Phase phase = Phase::hidden;
  std::vector<Guest> guests;
  int64_t seconds = 0;  // С подключения первого из присутствующих.
  bool files_allowed = true;
};

struct Texts {
  std::string heading, detail, interrupt, confirm, cancel;
};
Texts Text(const View& view, bool english);

// Состояние плашки. Только поток интерфейса.
class Plaque {
 public:
  using Clock = std::chrono::steady_clock;
  static constexpr std::chrono::seconds kInterruptedShown{5};

  View Update(std::vector<Guest> guests, bool files_allowed, Clock::time_point now);
  void ToggleCompact();
  void AskInterrupt();
  void CancelInterrupt();
  // Кого отключать; пусто — подтверждать нечего.
  std::vector<std::string> ConfirmInterrupt(Clock::time_point now);

 private:
  struct Present {
    Guest guest;
    Clock::time_point since;
  };
  Phase phase_ = Phase::hidden;
  bool compact_ = false;
  std::vector<Present> present_;
  std::vector<std::string> interrupted_;  // Кого отключили последним нажатием.
  Clock::time_point interrupted_until_{};
};

}  // namespace session_notice
}  // namespace virtualoff

#endif
