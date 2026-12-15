// VIRTUALOFF: согласие пользователя ПК на прямое подключение инженера
// (docs/specs/2026-12-16-connect-consent.md). Здесь только логика без окон:
// разбор сигнальных сообщений, очередь запросов с отсчётом и текст окна.

#ifndef _CONNECT_CONSENT_H_
#define _CONNECT_CONSENT_H_

#include <atomic>
#include <chrono>
#include <cstddef>
#include <deque>
#include <mutex>
#include <nlohmann/json.hpp>
#include <optional>
#include <string>
#include <string_view>
#include <unordered_set>

namespace virtualoff {
namespace connect_consent {

// Поле `capabilities` в `login`: сервер шлёт запрос только тем, кто это сообщил.
inline constexpr const char* kCapability = "connect_consent";
inline constexpr const char* kMessageType = "connect_consent";
inline constexpr const char* kDefaultCompany = "VIRTUAL OFFICE";
inline constexpr int kDefaultTimeoutSeconds = 30;
inline constexpr int kMaxTimeoutSeconds = 120;
inline constexpr size_t kMaxNameChars = 64;
inline constexpr size_t kRequestIdLength = 32;

enum class Decision { allow, deny };
enum class Action { request, cancel };

struct Request {
  std::string id;
  std::string engineer;
  std::string company = kDefaultCompany;
  int timeout_seconds = kDefaultTimeoutSeconds;
};

struct Message {
  Action action = Action::request;
  Request request;  // Для cancel заполнен только id.
};

// Добавляет `connect_consent` в `capabilities` запроса входа, сохраняя
// остальные значения. Вызывать только там, где окно согласия есть (Windows).
void AdvertiseCapability(nlohmann::json& login);

bool IsConsentMessage(const nlohmann::json& message);
// nullopt — сообщение испорчено и должно быть проигнорировано.
std::optional<Message> Parse(const nlohmann::json& message);
bool ValidRequestId(std::string_view id);
// Убирает управляющие символы, символы смены направления текста и неверный
// UTF-8, сжимает пробелы и обрезает до max_chars символов (не байтов).
std::string SanitizeName(std::string_view text, size_t max_chars = kMaxNameChars);
// Готовое сообщение ответа серверу соединения.
std::string ReplyWire(const std::string& request_id, Decision decision);

// Что показывает окно в текущий момент.
struct View {
  Request request;
  int seconds_left = 0;
  float fraction = 0;  // Доля оставшегося времени: 1 → 0.
};

struct Texts {
  std::string title, lead, engineer, tail, hint, countdown, allow, deny;
};
Texts Text(const View& view, bool english);

// Запросы ждут ответа по очереди: окно показывает самый ранний. Потокобезопасно:
// запрос приходит из потока соединения, окно живёт в потоке интерфейса.
class Queue {
 public:
  using Clock = std::chrono::steady_clock;
  static constexpr size_t kMaxPending = 4;
  static constexpr size_t kRemembered = 32;
  enum class OfferResult { accepted, duplicate, full };

  OfferResult Offer(const Request& request, Clock::time_point now);
  // true — запрос был в ожидании и снят.
  bool Cancel(const std::string& id);
  // Самый ранний живой запрос; просроченные снимаются без ответа
  // (по истечении времени решение принимает сервер).
  std::optional<View> Current(Clock::time_point now);
  // Ответ серверу, если запрос ещё ждёт решения; иначе nullopt.
  std::optional<std::string> Decide(const std::string& id, Decision decision,
                                    Clock::time_point now);
  size_t Pending() const;
  // true — есть запрос, ждущий ответа (окно согласия открыто): удалённый ввод
  // от всех подключённых инженеров применять нельзя, иначе инженер сам нажмёт
  // «Разрешить». Просроченные запросы снимаются. Вызывается на каждое событие
  // ввода, поэтому без ожидающих запросов замок не берётся.
  bool BlocksInput(Clock::time_point now);

 private:
  struct Entry {
    Request request;
    Clock::time_point deadline;
  };
  void ExpireLocked(Clock::time_point now);
  void RememberLocked(const std::string& id);
  bool KnownLocked(const std::string& id) const;
  void PublishLocked() { has_pending_.store(!pending_.empty(), std::memory_order_release); }

  mutable std::mutex mutex_;
  std::deque<Entry> pending_;
  std::deque<std::string> finished_;
  std::atomic<bool> has_pending_{false};
};

// Решение по одному событию удалённого ввода, пока идёт запрос согласия.
// При первом отброшенном событии инженера нужно отпустить зажатые им клавиши
// и кнопки мыши, иначе их отпускание потеряется. Потокобезопасно.
class InputGuard {
 public:
  enum class Verdict { apply, drop, release };
  Verdict Check(const std::string& controller, bool consent_pending);

 private:
  std::mutex mutex_;
  std::unordered_set<std::string> released_;
};

}  // namespace connect_consent
}  // namespace virtualoff

#endif
