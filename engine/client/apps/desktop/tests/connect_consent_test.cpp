// Проверки логики окна согласия: разбор сообщений, очередь запросов, отсчёт, текст.
#include <chrono>
#include <iostream>
#include <string>

#include "runtime/connect_consent.h"

namespace {
using namespace virtualoff::connect_consent;
using Json = nlohmann::json;
using Clock = Queue::Clock;

const std::string kId = "0123456789abcdef0123456789abcdef";
const std::string kOtherId = "fedcba9876543210fedcba9876543210";

bool Expect(bool condition, const char* message) {
  if (condition) return true;
  std::cerr << "FAIL: " << message << '\n';
  return false;
}

Json RequestMessage(const std::string& id, const std::string& engineer = "Иван Петров") {
  return {{"type", "connect_consent"}, {"action", "request"}, {"request_id", id},
          {"engineer", engineer}, {"company", "VIRTUAL OFFICE"}, {"timeout_seconds", 30}};
}

Request MakeRequest(const std::string& id, int seconds = 30) {
  Request request;
  request.id = id;
  request.engineer = "Иван Петров";
  request.timeout_seconds = seconds;
  return request;
}

bool ParsesRequestAndCancel() {
  bool ok = true;
  const auto request = Parse(RequestMessage(kId));
  ok &= Expect(request && request->action == Action::request, "request is parsed");
  ok &= Expect(request && request->request.id == kId, "request id is kept");
  ok &= Expect(request && request->request.engineer == "Иван Петров", "engineer is kept");
  ok &= Expect(request && request->request.company == "VIRTUAL OFFICE", "company is kept");
  ok &= Expect(request && request->request.timeout_seconds == 30, "timeout is kept");

  const auto cancel = Parse({{"type", "connect_consent"}, {"action", "cancel"}, {"request_id", kId}});
  ok &= Expect(cancel && cancel->action == Action::cancel && cancel->request.id == kId,
               "cancel is parsed");
  return ok;
}

bool RejectsMalformedMessages() {
  bool ok = true;
  ok &= Expect(!Parse(Json::array()), "array is ignored");
  ok &= Expect(!Parse({{"type", "presence"}, {"action", "request"}, {"request_id", kId}}),
               "other type is ignored");
  ok &= Expect(!Parse({{"type", "connect_consent"}, {"action", "reply"}, {"request_id", kId}}),
               "reply from server is ignored");
  ok &= Expect(!Parse({{"type", "connect_consent"}, {"action", "request"}}), "missing id is ignored");
  ok &= Expect(!Parse(RequestMessage("short")), "short id is ignored");
  ok &= Expect(!Parse(RequestMessage(kId.substr(0, 31) + "g")), "non-hex id is ignored");
  ok &= Expect(!Parse({{"type", "connect_consent"}, {"action", "request"}, {"request_id", 42}}),
               "numeric id is ignored");
  auto bad_timeout = RequestMessage(kId);
  bad_timeout["timeout_seconds"] = 100000;
  const auto parsed = Parse(bad_timeout);
  ok &= Expect(parsed && parsed->request.timeout_seconds == kDefaultTimeoutSeconds,
               "out-of-range timeout falls back to 30 s");
  auto no_company = RequestMessage(kId);
  no_company.erase("company");
  const auto defaulted = Parse(no_company);
  ok &= Expect(defaulted && defaulted->request.company == kDefaultCompany, "company defaults");
  return ok;
}

bool SanitizesEngineerName() {
  bool ok = true;
  ok &= Expect(SanitizeName("  Иван\t\nПетров  ") == "Иван Петров", "spaces are collapsed");
  ok &= Expect(SanitizeName(std::string("Ив\x01" "ан\x7f")) == "Иван", "control chars are removed");
  ok &= Expect(SanitizeName("evil\xE2\x80\xAEgnp.exe") == "evilgnp.exe", "bidi override is removed");
  ok &= Expect(SanitizeName("bad\xC3(utf") == "bad(utf", "invalid UTF-8 is dropped");
  const std::string long_name(100, 'x');
  ok &= Expect(SanitizeName(long_name).size() == kMaxNameChars, "name is cut to 64 chars");
  std::string cyrillic;
  for (int i = 0; i < 70; ++i) cyrillic += "Ж";
  ok &= Expect(SanitizeName(cyrillic).size() == kMaxNameChars * 2,
               "cut counts characters, not bytes");
  const auto parsed = Parse(RequestMessage(kId, std::string(80, 'a') + "\x1b[31m"));
  ok &= Expect(parsed && parsed->request.engineer.size() == kMaxNameChars,
               "engineer from server is sanitized");
  return ok;
}

bool BuildsReplyAndCapabilities() {
  bool ok = true;
  const auto allow = Json::parse(ReplyWire(kId, Decision::allow));
  ok &= Expect(allow == Json{{"type", "connect_consent"}, {"action", "reply"},
                             {"request_id", kId}, {"decision", "allow"}},
               "allow reply matches the schema");
  const auto deny = Json::parse(ReplyWire(kId, Decision::deny));
  ok &= Expect(deny.at("decision") == "deny", "deny reply");

  Json login{{"type", "login"}, {"user_id", "123"}};
  AdvertiseCapability(login);
  AdvertiseCapability(login);
  ok &= Expect(login.at("capabilities") == Json::array({"connect_consent"}),
               "capability is advertised once");
  Json existing{{"type", "login"}, {"capabilities", {"other"}}};
  AdvertiseCapability(existing);
  ok &= Expect(existing.at("capabilities") == Json::array({"other", "connect_consent"}),
               "existing capabilities are kept");
  return ok;
}

bool QueueDeduplicatesAndDecides() {
  bool ok = true;
  Queue queue;
  const auto now = Clock::now();
  ok &= Expect(queue.Offer(MakeRequest(kId), now) == Queue::OfferResult::accepted, "first offer");
  ok &= Expect(queue.Offer(MakeRequest(kId), now) == Queue::OfferResult::duplicate,
               "repeated request id does not open a second window");
  ok &= Expect(queue.Pending() == 1, "one pending request");
  const auto reply = queue.Decide(kId, Decision::allow, now);
  ok &= Expect(reply && Json::parse(*reply).at("decision") == "allow", "decision gives reply");
  ok &= Expect(!queue.Decide(kId, Decision::deny, now), "second click sends nothing");
  ok &= Expect(queue.Offer(MakeRequest(kId), now) == Queue::OfferResult::duplicate,
               "decided request is not shown again");
  ok &= Expect(!queue.Current(now), "nothing left to show");
  return ok;
}

bool QueueCountsDownAndExpires() {
  bool ok = true;
  Queue queue;
  const auto start = Clock::now();
  queue.Offer(MakeRequest(kId, 30), start);
  auto view = queue.Current(start);
  ok &= Expect(view && view->seconds_left == 30 && view->fraction == 1.0f, "starts at 30 s");
  view = queue.Current(start + std::chrono::milliseconds(10500));
  ok &= Expect(view && view->seconds_left == 20, "rounds remaining seconds up");
  ok &= Expect(view && view->fraction > 0.64f && view->fraction < 0.66f, "fraction follows time");
  ok &= Expect(!queue.Current(start + std::chrono::seconds(30)), "window closes at zero");
  ok &= Expect(!queue.Decide(kId, Decision::allow, start + std::chrono::seconds(31)),
               "late click sends nothing: the server already decided");
  return ok;
}

bool QueueCancelsAndOrders() {
  bool ok = true;
  Queue queue;
  const auto now = Clock::now();
  queue.Offer(MakeRequest(kId), now);
  queue.Offer(MakeRequest(kOtherId), now);
  auto view = queue.Current(now);
  ok &= Expect(view && view->request.id == kId, "earliest request is shown first");
  ok &= Expect(queue.Cancel(kId), "cancel removes the shown request");
  view = queue.Current(now);
  ok &= Expect(view && view->request.id == kOtherId, "next request is shown");
  ok &= Expect(!queue.Decide(kId, Decision::allow, now), "cancelled request cannot be answered");

  Queue early;
  ok &= Expect(!early.Cancel(kId), "cancel before request");
  ok &= Expect(early.Offer(MakeRequest(kId), now) == Queue::OfferResult::duplicate,
               "request after its cancel is not shown");
  return ok;
}

bool QueueLimitsPending() {
  bool ok = true;
  Queue queue;
  const auto now = Clock::now();
  for (size_t i = 0; i < Queue::kMaxPending; ++i) {
    std::string id(kRequestIdLength, '0');
    id.back() = static_cast<char>('a' + i);
    ok &= Expect(queue.Offer(MakeRequest(id), now) == Queue::OfferResult::accepted, "offer fits");
  }
  ok &= Expect(queue.Offer(MakeRequest(kOtherId), now) == Queue::OfferResult::full,
               "too many requests are refused");
  return ok;
}

bool FormatsWindowText() {
  bool ok = true;
  View view;
  view.request = MakeRequest(kId);
  view.seconds_left = 17;
  const auto ru = Text(view, false);
  ok &= Expect(ru.lead == "Инженер" && ru.engineer == "Иван Петров", "ru lead and name");
  ok &= Expect(ru.tail == "(VIRTUAL OFFICE) хочет подключиться к вашему компьютеру.", "ru tail");
  ok &= Expect(ru.allow == "Разрешить" && ru.deny == "Отклонить", "ru buttons");
  ok &= Expect(ru.countdown == "Окно закроется через 17 с", "ru countdown");
  const auto en = Text(view, true);
  ok &= Expect(en.allow == "Allow" && en.countdown == "Closes in 17 s", "en text");
  view.request.engineer.clear();
  ok &= Expect(Text(view, false).engineer == "(имя не указано)", "empty name placeholder");
  return ok;
}

bool BlocksInputWhilePending() {
  bool ok = true;
  Queue queue;
  const auto start = Clock::now();
  ok &= Expect(!queue.BlocksInput(start), "no request, remote input goes through");
  queue.Offer(MakeRequest(kId, 30), start);
  ok &= Expect(queue.BlocksInput(start), "pending request blocks remote input");
  queue.Decide(kId, Decision::allow, start);
  ok &= Expect(!queue.BlocksInput(start), "answer unblocks remote input");

  queue.Offer(MakeRequest(kOtherId, 30), start);
  ok &= Expect(queue.Cancel(kOtherId) && !queue.BlocksInput(start), "cancel unblocks remote input");

  Queue timed;
  timed.Offer(MakeRequest(kId, 5), start);
  ok &= Expect(timed.BlocksInput(start + std::chrono::seconds(4)), "blocked until timeout");
  ok &= Expect(!timed.BlocksInput(start + std::chrono::seconds(5)), "timeout unblocks remote input");

  Queue two;
  two.Offer(MakeRequest(kId), start);
  two.Offer(MakeRequest(kOtherId), start);
  two.Decide(kId, Decision::deny, start);
  ok &= Expect(two.BlocksInput(start), "next queued request keeps input blocked");
  return ok;
}

bool GuardReleasesOncePerController() {
  bool ok = true;
  InputGuard guard;
  const std::string a = "engineer-a", b = "engineer-b";
  ok &= Expect(guard.Check(a, false) == InputGuard::Verdict::apply, "input applies without request");
  ok &= Expect(guard.Check(a, true) == InputGuard::Verdict::release,
               "first blocked event releases held keys and buttons");
  ok &= Expect(guard.Check(a, true) == InputGuard::Verdict::drop, "later events are dropped");
  ok &= Expect(guard.Check(b, true) == InputGuard::Verdict::release,
               "every connected engineer is blocked and released");
  ok &= Expect(guard.Check(a, false) == InputGuard::Verdict::apply, "input applies after answer");
  ok &= Expect(guard.Check(b, true) == InputGuard::Verdict::release,
               "a new request releases again");
  return ok;
}

}  // namespace

int main() {
  bool ok = true;
  ok &= ParsesRequestAndCancel();
  ok &= RejectsMalformedMessages();
  ok &= SanitizesEngineerName();
  ok &= BuildsReplyAndCapabilities();
  ok &= QueueDeduplicatesAndDecides();
  ok &= QueueCountsDownAndExpires();
  ok &= QueueCancelsAndOrders();
  ok &= QueueLimitsPending();
  ok &= FormatsWindowText();
  ok &= BlocksInputWhilePending();
  ok &= GuardReleasesOncePerController();
  if (!ok) return 1;
  std::cout << "connect_consent_test: OK\n";
  return 0;
}
