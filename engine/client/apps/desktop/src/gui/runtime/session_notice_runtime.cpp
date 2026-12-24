// VIRTUALOFF: исполнение запрета файлов и «Прервать» в программе на ПК
// (docs/specs/2026-12-24-session-plaque.md).
#include <file_transfer_format.h>
#include <stream_names.h>

#include <string>
#include <string_view>

#include "rd_log.h"
#include "runtime/gui_runtime.h"

namespace virtualoff {

bool GuiRuntime::FilesDeniedFor(const std::string& remote_id) {
  // Запрет касается этого ПК как управляемого. Окна, где отсюда смотрят чужой ПК, не трогаем.
  return !session_notice_.FilesAllowed() && !FindRemoteSession(remote_id);
}

#ifndef _WIN32
// Mac и Linux пока не сообщают `session_policy`: запрета им не присылают.
bool GuiRuntime::DropDeniedFiles(const std::string&, const std::string&, const char*, size_t) {
  return false;
}
#endif

bool GuiRuntime::IsFileRefusal(std::string_view stream, const char* data, size_t size) {
  if (stream == kFileStream) {
    FileChunkView chunk;
    return DecodeFileChunk(data, size, &chunk) && (chunk.header.flags & kFileCancelFlag) != 0;
  }
  if (stream == kFileFeedbackStream) {
    FileTransferAck ack{};
    return DecodeFileTransferAck(data, size, &ack) && (ack.flags & 2) != 0;
  }
  return stream == kClipboardFilesStream && ClipboardFileTransfer::IsRevocation(std::string(data, size));
}

void GuiRuntime::TickFilePolicy() {
  const bool allowed = session_notice_.FilesAllowed();
  if (allowed == applied_files_allowed_) return;
  applied_files_allowed_ = allowed;
  LOG_INFO("File transfer on this computer is {}", allowed ? "allowed" : "denied");
  if (!allowed) {
    for (const auto& id : ConnectedControllers()) {
      const auto events = ControllerEvents(id);
      if (!events) continue;
      clipboard_.RevokeSessionFileOffers(id);
      // Обрывает идущие передачи с отказом инженеру; сеанс и возможности на случай снятия запрета остаются.
      transfers_.AbortPeer(events.get(), id);
    }
  }
  RefreshHostCapabilities();
}

void GuiRuntime::InterruptControllers(const std::vector<std::string>& ids) {
  if (ids.empty()) return;
  LOG_INFO("The user interrupts {} remote session(s)", ids.size());
  // Сначала предупреждаем сервер: он запомнит прерывание и скажет инженерам, почему всё закрылось.
  // Сервер недоступен — отключаем всё равно.
  const auto wire = session_notice::InterruptWire();
#ifdef _WIN32
  const bool told = managed_host_frontend_
      ? SendLocalHostCommand({{"op", "signal"}, {"message", wire}})
      : SendRegistrationMessage(wire.data(), wire.size()) == 0;
#else
  const bool told = SendRegistrationMessage(wire.data(), wire.size()) == 0;
#endif
  if (!told) LOG_WARN("Could not report the interruption to the connection server");
  for (const auto& id : ids) CloseServerController(id);
}

}  // namespace virtualoff
