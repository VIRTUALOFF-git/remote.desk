// Плашка «Идёт подключение» и запрет файлов: сообщения сервера, состояние, тексты.
#include <iostream>
#include <string>

#include <stream_names.h>

#include "runtime/session_notice.h"

using namespace virtualoff::session_notice;
using Json = nlohmann::json;
using std::chrono::seconds;

namespace {
bool Expect(bool value, const char* message) {
  if (!value) std::cerr << "FAIL: " << message << '\n';
  return value;
}

bool TestMessages() {
  State state;
  bool ok = Expect(state.FilesAllowed(), "files are allowed until the server says otherwise");
  ok &= Expect(!state.Receive({{"type", "presence"}}), "other messages are not consumed");
  ok &= Expect(!state.Receive(Json::array()), "not an object");
  ok &= Expect(state.Receive({{"type", "session_policy"}, {"files", false}}), "policy is consumed");
  ok &= Expect(!state.FilesAllowed(), "files are denied");
  state.Receive({{"type", "session_policy"}, {"files", "yes"}});
  state.Receive({{"type", "session_policy"}});
  ok &= Expect(!state.FilesAllowed(), "a malformed policy does not lift the ban");
  ok &= Expect(!state.Engineer("C-1"), "unknown guest");
  state.Receive({{"type", "session_peer"}, {"user_id", "C-1"}, {"engineer", "Иван\n Петров\u202E"}});
  state.Receive({{"type", "session_peer"}, {"user_id", "C-2"}, {"engineer", ""}});
  ok &= Expect(state.Engineer("C-1") == "Иван Петров", "name is cleaned");
  ok &= Expect(state.Engineer("C-2") == "", "password login is known and has no name");
  state.Receive({{"type", "session_peer"}, {"user_id", "C-1"}, {"engineer", ""}});
  ok &= Expect(state.Engineer("C-1") == "", "the latest admission wins");
  state.Receive({{"type", "session_peer"}, {"user_id", "C-3"}, {"engineer", 5}});
  state.Receive({{"type", "session_peer"}, {"user_id", std::string(200, 'x')}, {"engineer", "А"}});
  ok &= Expect(!state.Engineer("C-3"), "malformed peer is ignored");
  for (size_t i = 0; i < State::kMaxPeers; ++i)
    state.Receive({{"type", "session_peer"}, {"user_id", "N" + std::to_string(i)}, {"engineer", "Б"}});
  ok &= Expect(!state.Engineer("C-1") && state.Engineer("N0") == "Б", "old names are dropped");

  State copy;
  copy.Import(Json::parse(state.Export().dump()));
  ok &= Expect(!copy.FilesAllowed() && copy.Engineer("N0") == "Б", "service passes the state on");
  copy.Import({{"files", true}, {"peers", Json::array({1, {{"id", ""}}})}});
  ok &= Expect(copy.FilesAllowed() && !copy.Engineer("N0"), "import replaces the state");
  copy.Import("broken");
  ok &= Expect(copy.FilesAllowed(), "broken import is ignored");
  return ok;
}

bool TestFilePackets() {
  bool ok = Expect(IsFilePacket("file", "x") == IsFileStream("file"), "stream decides first");
  for (const char* stream : {virtualoff::kFileStream, virtualoff::kFileFeedbackStream,
                             virtualoff::kClipboardFilesStream})
    ok &= Expect(IsFilePacket(stream, "\x01"), "file streams carry only files");
  const char* control = virtualoff::kControlStream;
  ok &= Expect(IsFilePacket(control, R"({"type":"file_browser","op":"list","id":1})"),
               "file window request");
  ok &= Expect(!IsFilePacket(control, R"({"type":0,"text":"file_browser"})"), "not a request");
  ok &= Expect(!IsFilePacket(control, "file_browser {broken"), "broken data is not a request");
  ok &= Expect(!IsFilePacket(control, R"({"type":1})"), "input is not a file");
  return ok;
}

bool TestLogin() {
  Json login = {{"type", "login"}, {"capabilities", {"connect_consent"}}};
  AdvertiseCapability(login);
  AdvertiseCapability(login);
  return Expect(login["capabilities"] == Json::array({"connect_consent", "session_policy"}),
                "capability is added once") &
         Expect(Json::parse(InterruptWire()) == Json{{"type", "session_interrupt"}}, "wire");
}

bool TestPlaque() {
  Plaque plaque;
  auto now = Plaque::Clock::now();
  const Guest ivan{"C-1", "Иван"}, second{"C-2", ""};
  bool ok = Expect(plaque.Update({}, true, now).phase == Phase::hidden, "nobody — hidden");
  auto view = plaque.Update({ivan}, true, now);
  ok &= Expect(view.phase == Phase::active && view.seconds == 0, "shown at once");
  view = plaque.Update({ivan, second}, true, now + seconds(75));
  ok &= Expect(view.seconds == 75 && view.guests.size() == 2, "time counts from the first guest");
  plaque.ToggleCompact();
  ok &= Expect(plaque.Update({ivan}, true, now).phase == Phase::compact, "collapsed");
  plaque.AskInterrupt();
  ok &= Expect(plaque.Update({ivan}, true, now).phase == Phase::compact, "no button when collapsed");
  ok &= Expect(plaque.ConfirmInterrupt(now).empty(), "nothing without the question");
  plaque.ToggleCompact();
  plaque.AskInterrupt();
  ok &= Expect(plaque.Update({ivan}, true, now).phase == Phase::confirm, "question");
  plaque.CancelInterrupt();
  ok &= Expect(plaque.Update({ivan}, true, now).phase == Phase::active, "changed their mind");
  plaque.AskInterrupt();
  plaque.Update({ivan, second}, true, now);
  ok &= Expect(plaque.ConfirmInterrupt(now) == std::vector<std::string>{"C-1", "C-2"},
               "everyone is disconnected");
  ok &= Expect(plaque.Update({ivan}, true, now + seconds(1)).phase == Phase::interrupted, "result");
  ok &= Expect(plaque.Update({}, true, now + seconds(4)).phase == Phase::interrupted, "still shown");
  ok &= Expect(plaque.Update({}, true, now + seconds(5)).phase == Phase::hidden, "goes away");
  return ok;
}

bool TestAfterInterrupt() {
  bool ok = true;
  const auto now = Plaque::Clock::now();
  const auto interrupted = [&](Plaque& plaque) {
    plaque.Update({{"C-1", "Иван"}}, true, now);
    plaque.AskInterrupt();
    plaque.ConfirmInterrupt(now);
  };
  Plaque stuck;
  interrupted(stuck);
  ok &= Expect(stuck.Update({{"C-1", "Иван"}}, true, now + seconds(5)).phase == Phase::active,
               "a session that did not close is shown again");
  Plaque other;
  interrupted(other);
  ok &= Expect(other.Update({{"C-2", "Анна"}}, true, now + seconds(1)).phase == Phase::active,
               "a new engineer is shown at once");
  Plaque same;
  interrupted(same);
  same.Update({}, true, now + seconds(1));
  ok &= Expect(same.Update({{"C-1", "Иван"}}, true, now + seconds(2)).phase == Phase::active,
               "the same engineer coming back is shown at once");
  Plaque question;
  question.Update({{"C-1", "Иван"}}, true, now);
  question.AskInterrupt();
  ok &= Expect(question.Update({}, true, now).phase == Phase::hidden, "engineer left by themselves");
  Plaque fresh;
  fresh.Update({{"C-1", "Иван"}}, true, now);
  fresh.ToggleCompact();
  fresh.Update({}, true, now);
  ok &= Expect(fresh.Update({{"C-1", "Иван"}}, true, now).phase == Phase::active,
               "a new session starts expanded");
  return ok;
}

bool TestTexts() {
  View view;
  view.phase = Phase::active;
  view.guests = {{"C-1", "Иван Петров"}};
  view.seconds = 754;
  bool ok = Expect(Text(view, false).heading == "Идёт подключение: Иван Петров", "name");
  ok &= Expect(Text(view, false).detail == "VIRTUAL OFFICE · 12:34", "detail");
  view.files_allowed = false;
  view.seconds = 3661;
  ok &= Expect(Text(view, false).detail == "VIRTUAL OFFICE · 1:01:01 · передача файлов запрещена",
               "ban is visible");
  view.guests = {{"C-1", ""}};
  view.files_allowed = true;
  view.seconds = 5;
  ok &= Expect(Text(view, false).heading == "Подключение по ID и паролю", "password login");
  ok &= Expect(Text(view, false).detail == "0:05", "no company for an unknown person");
  view.guests = {{"C-1", std::nullopt}};
  ok &= Expect(Text(view, false).heading == "К компьютеру подключились", "nothing is known");
  view.guests = {{"C-1", "Иван"}, {"C-2", ""}};
  ok &= Expect(Text(view, false).heading == "Подключены: Иван, по ID и паролю", "several");
  view.phase = Phase::compact;
  view.guests = {{"C-1", "Иван"}};
  ok &= Expect(Text(view, false).heading == "Иван · 0:05", "collapsed");
  view.phase = Phase::confirm;
  ok &= Expect(Text(view, false).confirm == "Да, прервать", "confirm");
  view.phase = Phase::interrupted;
  ok &= Expect(Text(view, false).heading == "Подключение прервано", "done");
  ok &= Expect(Text(view, true).heading == "Disconnected", "english");
  return ok;
}
}  // namespace

int main() {
  bool ok = TestMessages();
  ok &= TestFilePackets();
  ok &= TestLogin();
  ok &= TestPlaque();
  ok &= TestAfterInterrupt();
  ok &= TestTexts();
  if (!ok) return 1;
  std::cout << "session_notice_test: OK\n";
  return 0;
}
