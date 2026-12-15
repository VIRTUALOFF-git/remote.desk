#include "runtime/connect_consent.h"

#include <algorithm>
#include <cmath>
#include <cstdint>

namespace virtualoff {
namespace connect_consent {
namespace {

// Декодирует один символ UTF-8. 0 байт — последовательность неверна.
size_t DecodeUtf8(std::string_view text, size_t pos, uint32_t& code) {
  const auto byte = [&](size_t i) { return static_cast<unsigned char>(text[pos + i]); };
  const unsigned char lead = byte(0);
  size_t length = 0;
  uint32_t min = 0;
  if (lead < 0x80) {
    code = lead;
    return 1;
  } else if ((lead & 0xE0) == 0xC0) {
    length = 2; code = lead & 0x1F; min = 0x80;
  } else if ((lead & 0xF0) == 0xE0) {
    length = 3; code = lead & 0x0F; min = 0x800;
  } else if ((lead & 0xF8) == 0xF0) {
    length = 4; code = lead & 0x07; min = 0x10000;
  } else {
    return 0;
  }
  if (pos + length > text.size()) return 0;
  for (size_t i = 1; i < length; ++i) {
    if ((byte(i) & 0xC0) != 0x80) return 0;
    code = (code << 6) | (byte(i) & 0x3F);
  }
  if (code < min || code > 0x10FFFF || (code >= 0xD800 && code <= 0xDFFF)) return 0;
  return length;
}

bool Hidden(uint32_t code) {
  return code < 0x20 || (code >= 0x7F && code <= 0x9F) ||
         (code >= 0x200B && code <= 0x200F) ||  // Нулевой ширины и метки направления.
         (code >= 0x202A && code <= 0x202E) ||  // Встраивание и подмена направления.
         (code >= 0x2066 && code <= 0x2069) || code == 0xFEFF;
}

bool Space(uint32_t code) {
  return code == ' ' || code == 0xA0 || code == 0x2028 || code == 0x2029 ||
         code == 0x3000 || (code >= 0x2000 && code <= 0x200A);
}

std::string Field(const nlohmann::json& message, const char* key) {
  const auto found = message.find(key);
  return found != message.end() && found->is_string() ? found->get<std::string>() : std::string{};
}

std::string Replace(std::string text, std::string_view key, const std::string& value) {
  const auto pos = text.find(key);
  if (pos != std::string::npos) text.replace(pos, key.size(), value);
  return text;
}

}  // namespace

void AdvertiseCapability(nlohmann::json& login) {
  if (!login.is_object()) return;
  auto& list = login["capabilities"];
  if (!list.is_array()) list = nlohmann::json::array();
  if (std::find(list.begin(), list.end(), kCapability) == list.end()) list.push_back(kCapability);
}

bool IsConsentMessage(const nlohmann::json& message) {
  if (!message.is_object()) return false;
  const auto type = message.find("type");
  return type != message.end() && type->is_string() && *type == kMessageType;
}

bool ValidRequestId(std::string_view id) {
  return id.size() == kRequestIdLength &&
         std::all_of(id.begin(), id.end(), [](char c) {
           return (c >= '0' && c <= '9') || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F');
         });
}

std::string SanitizeName(std::string_view text, size_t max_chars) {
  std::string result;
  size_t chars = 0;
  bool pending_space = false;
  for (size_t pos = 0; pos < text.size() && chars < max_chars;) {
    uint32_t code = 0;
    const size_t length = DecodeUtf8(text, pos, code);
    if (length == 0) {
      ++pos;  // Неверный байт пропускаем.
      continue;
    }
    const auto piece = text.substr(pos, length);
    pos += length;
    if (Space(code) || code == '\t' || code == '\n' || code == '\r') {
      pending_space = !result.empty();
      continue;
    }
    if (Hidden(code)) continue;
    if (pending_space) {
      if (chars + 1 >= max_chars) break;
      result.push_back(' ');
      ++chars;
      pending_space = false;
    }
    result.append(piece);
    ++chars;
  }
  return result;
}

std::optional<Message> Parse(const nlohmann::json& message) {
  if (!IsConsentMessage(message)) return std::nullopt;
  const auto action = Field(message, "action");
  Message parsed;
  parsed.request.id = Field(message, "request_id");
  if (!ValidRequestId(parsed.request.id)) return std::nullopt;
  if (action == "cancel") {
    parsed.action = Action::cancel;
    return parsed;
  }
  if (action != "request") return std::nullopt;
  parsed.action = Action::request;
  parsed.request.engineer = SanitizeName(Field(message, "engineer"));
  const auto company = SanitizeName(Field(message, "company"));
  parsed.request.company = company.empty() ? kDefaultCompany : company;
  const auto timeout = message.find("timeout_seconds");
  if (timeout != message.end() && timeout->is_number_integer()) {
    const auto seconds = timeout->get<int64_t>();
    if (seconds >= 1 && seconds <= kMaxTimeoutSeconds)
      parsed.request.timeout_seconds = static_cast<int>(seconds);
  }
  return parsed;
}

std::string ReplyWire(const std::string& request_id, Decision decision) {
  return nlohmann::json{{"type", kMessageType},
                        {"action", "reply"},
                        {"request_id", request_id},
                        {"decision", decision == Decision::allow ? "allow" : "deny"}}
      .dump();
}

Texts Text(const View& view, bool english) {
  Texts text;
  const auto seconds = std::to_string(std::max(0, view.seconds_left));
  const auto& company = view.request.company;
  if (english) {
    text.title = "Connection request";
    text.lead = "Engineer";
    text.engineer = view.request.engineer.empty() ? "(name not provided)" : view.request.engineer;
    text.tail = "(" + company + ") wants to connect to your computer.";
    text.hint = "If you are not expecting this, choose Deny.";
    text.countdown = Replace("Closes in {0} s", "{0}", seconds);
    text.allow = "Allow";
    text.deny = "Deny";
  } else {
    text.title = "Запрос на подключение";
    text.lead = "Инженер";
    text.engineer = view.request.engineer.empty() ? "(имя не указано)" : view.request.engineer;
    text.tail = "(" + company + ") хочет подключиться к вашему компьютеру.";
    text.hint = "Если вы не ждёте подключения, нажмите «Отклонить».";
    text.countdown = Replace("Окно закроется через {0} с", "{0}", seconds);
    text.allow = "Разрешить";
    text.deny = "Отклонить";
  }
  return text;
}

Queue::OfferResult Queue::Offer(const Request& request, Clock::time_point now) {
  std::lock_guard lock(mutex_);
  ExpireLocked(now);
  if (KnownLocked(request.id)) return OfferResult::duplicate;
  if (pending_.size() >= kMaxPending) return OfferResult::full;
  const int seconds = std::clamp(request.timeout_seconds, 1, kMaxTimeoutSeconds);
  pending_.push_back({request, now + std::chrono::seconds(seconds)});
  pending_.back().request.timeout_seconds = seconds;
  PublishLocked();
  return OfferResult::accepted;
}

bool Queue::Cancel(const std::string& id) {
  std::lock_guard lock(mutex_);
  const auto found = std::find_if(pending_.begin(), pending_.end(),
                                  [&](const Entry& entry) { return entry.request.id == id; });
  if (found == pending_.end()) {
    // Отмена могла обогнать запрос: такой id больше не показываем.
    if (!KnownLocked(id)) RememberLocked(id);
    return false;
  }
  pending_.erase(found);
  RememberLocked(id);
  PublishLocked();
  return true;
}

std::optional<View> Queue::Current(Clock::time_point now) {
  std::lock_guard lock(mutex_);
  ExpireLocked(now);
  if (pending_.empty()) return std::nullopt;
  const auto& entry = pending_.front();
  const auto total = std::chrono::duration<double>(std::chrono::seconds(entry.request.timeout_seconds));
  const auto left = std::chrono::duration<double>(entry.deadline - now);
  View view;
  view.request = entry.request;
  view.seconds_left = static_cast<int>(std::ceil(left.count()));
  view.fraction = static_cast<float>(std::clamp(left.count() / total.count(), 0.0, 1.0));
  return view;
}

std::optional<std::string> Queue::Decide(const std::string& id, Decision decision,
                                         Clock::time_point now) {
  std::lock_guard lock(mutex_);
  ExpireLocked(now);
  const auto found = std::find_if(pending_.begin(), pending_.end(),
                                  [&](const Entry& entry) { return entry.request.id == id; });
  if (found == pending_.end()) return std::nullopt;
  pending_.erase(found);
  RememberLocked(id);
  PublishLocked();
  return ReplyWire(id, decision);
}

size_t Queue::Pending() const {
  std::lock_guard lock(mutex_);
  return pending_.size();
}

bool Queue::BlocksInput(Clock::time_point now) {
  if (!has_pending_.load(std::memory_order_acquire)) return false;
  std::lock_guard lock(mutex_);
  ExpireLocked(now);
  return !pending_.empty();
}

void Queue::ExpireLocked(Clock::time_point now) {
  while (true) {
    const auto expired = std::find_if(pending_.begin(), pending_.end(),
                                      [&](const Entry& entry) { return entry.deadline <= now; });
    if (expired == pending_.end()) break;
    RememberLocked(expired->request.id);
    pending_.erase(expired);
  }
  PublishLocked();
}

void Queue::RememberLocked(const std::string& id) {
  finished_.push_back(id);
  while (finished_.size() > kRemembered) finished_.pop_front();
}

bool Queue::KnownLocked(const std::string& id) const {
  return std::any_of(pending_.begin(), pending_.end(),
                     [&](const Entry& entry) { return entry.request.id == id; }) ||
         std::find(finished_.begin(), finished_.end(), id) != finished_.end();
}

InputGuard::Verdict InputGuard::Check(const std::string& controller, bool consent_pending) {
  std::lock_guard lock(mutex_);
  if (!consent_pending) {
    released_.clear();
    return Verdict::apply;
  }
  return released_.insert(controller).second ? Verdict::release : Verdict::drop;
}

}  // namespace connect_consent
}  // namespace virtualoff
