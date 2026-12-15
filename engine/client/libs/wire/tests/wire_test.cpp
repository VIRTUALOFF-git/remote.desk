#include <cstring>
#include <cstdint>
#include <iostream>
#include <limits>
#include <string>

#include <annotation_message.h>
#include <display_stream_id.h>
#include <file_transfer_format.h>
#include <remote_action.h>
#include <stream_names.h>

namespace {

bool Expect(bool condition, const char* message) {
  if (condition) return true;
  std::cerr << message << '\n';
  return false;
}

}  // namespace

int main() {
  bool ok = true;

  ok &= Expect(static_cast<int>(virtualoff::ControlType::invalid) == -1 &&
                   static_cast<int>(virtualoff::ControlType::mouse) == 0 &&
                   static_cast<int>(virtualoff::ControlType::keyboard) == 1 &&
                   static_cast<int>(virtualoff::ControlType::audio_capture) == 2 &&
                   static_cast<int>(virtualoff::ControlType::host_infomation) == 3 &&
                   static_cast<int>(virtualoff::ControlType::display_id) == 4 &&
                   static_cast<int>(virtualoff::ControlType::service_status) == 5 &&
                   static_cast<int>(virtualoff::ControlType::service_command) == 6 &&
                   static_cast<int>(virtualoff::ControlType::keyboard_state) == 7 &&
                   static_cast<int>(virtualoff::ControlType::cursor_state) == 8 &&
                   static_cast<int>(virtualoff::ControlType::privacy_command) == 9 &&
                   static_cast<int>(virtualoff::ControlType::privacy_status) == 10 &&
                   static_cast<int>(virtualoff::ControlType::cursor_image) == 20,
               "ControlType wire values changed");
  ok &= Expect(static_cast<int>(virtualoff::RemoteCursorShape::default_cursor) ==
                       0 &&
                   static_cast<int>(virtualoff::RemoteCursorShape::pointer) == 3 &&
                   static_cast<int>(virtualoff::RemoteCursorShape::nwse_resize) ==
                       28,
               "remote cursor wire values changed");
  ok &= Expect(sizeof(virtualoff::FileChunkHeader) == 31 &&
                   sizeof(virtualoff::FileTransferAck) == 28,
               "file transfer wire structure size changed");

  virtualoff::RemoteAction unset_action{};
  ok &= Expect(unset_action.type == virtualoff::ControlType::invalid,
               "default RemoteAction should be invalid");
  ok &= Expect(unset_action.to_json().empty(),
               "invalid RemoteAction should not be serialized");

  virtualoff::RemoteAction parsed_invalid{};
  ok &= Expect(!parsed_invalid.from_json("{\"type\":-1}"),
               "invalid RemoteAction JSON should be rejected");

  virtualoff::RemoteAction unknown_action{};
  unknown_action.type = static_cast<virtualoff::ControlType>(999);
  ok &= Expect(unknown_action.to_json().empty(),
               "unknown RemoteAction type should not be serialized");

  virtualoff::RemoteAction mouse{};
  mouse.type = virtualoff::ControlType::mouse;
  mouse.m = {0.25f, 0.75f, -1, virtualoff::MouseFlag::wheel_vertical};
  virtualoff::RemoteAction parsed_mouse{};
  ok &= Expect(parsed_mouse.from_json(mouse.to_json()),
               "mouse JSON should decode");
  ok &= Expect(parsed_mouse.type == virtualoff::ControlType::mouse &&
                   parsed_mouse.m.x == mouse.m.x &&
                   parsed_mouse.m.y == mouse.m.y &&
                   parsed_mouse.m.s == mouse.m.s &&
                   parsed_mouse.m.flag == mouse.m.flag,
               "mouse JSON round trip changed fields");

  virtualoff::RemoteAction cursor{};
  cursor.type = virtualoff::ControlType::cursor_state;
  cursor.cs = {42, true, virtualoff::RemoteCursorShape::pointer,
               true, 0.25f, 0.75f, 0.001f, -0.002f, 1, true,
               virtualoff::CursorRenderMode::separate,
               virtualoff::CursorHiddenReason::unspecified, UINT64_MAX};
  virtualoff::RemoteAction parsed_cursor{};
  ok &= Expect(parsed_cursor.from_json(cursor.to_json()) &&
                   parsed_cursor.type == virtualoff::ControlType::cursor_state &&
                   parsed_cursor.cs.seq == cursor.cs.seq &&
                   parsed_cursor.cs.visible == cursor.cs.visible &&
                   parsed_cursor.cs.shape == cursor.cs.shape &&
                   parsed_cursor.cs.position_valid &&
                   parsed_cursor.cs.x == cursor.cs.x &&
                   parsed_cursor.cs.y == cursor.cs.y &&
                   parsed_cursor.cs.visual_offset_x ==
                       cursor.cs.visual_offset_x &&
                   parsed_cursor.cs.visual_offset_y ==
                       cursor.cs.visual_offset_y &&
                   parsed_cursor.cs.display_id == cursor.cs.display_id &&
                   parsed_cursor.cs.position_update &&
                   parsed_cursor.cs.image_id == UINT64_MAX,
               "cursor state JSON round trip changed position fields");

  virtualoff::RemoteAction legacy_cursor{};
  ok &= Expect(legacy_cursor.from_json(
                   "{\"type\":8,\"cursor_state\":{\"seq\":1,"
                   "\"visible\":true,\"shape\":0}}") &&
                   !legacy_cursor.cs.position_valid &&
                   legacy_cursor.cs.position_update &&
                   legacy_cursor.cs.display_id == -1 &&
                   legacy_cursor.cs.image_id == 0,
               "legacy cursor state JSON should remain compatible");

  virtualoff::RemoteAction shape_only_cursor{};
  shape_only_cursor.type = virtualoff::ControlType::cursor_state;
  shape_only_cursor.cs = cursor.cs;
  shape_only_cursor.cs.position_update = false;
  virtualoff::RemoteAction parsed_shape_only_cursor{};
  ok &= Expect(parsed_shape_only_cursor.from_json(
                   shape_only_cursor.to_json()) &&
                   !parsed_shape_only_cursor.cs.position_update &&
                   parsed_shape_only_cursor.cs.shape == cursor.cs.shape,
               "shape-only cursor state should preserve update semantics");

  virtualoff::RemoteAction image{};
  image.type = virtualoff::ControlType::cursor_image;
  image.cursor_bitmap = {UINT64_MAX, 32, 24, 6, 24, 1.5f, "aGVsbG8="};
  virtualoff::RemoteAction parsed_image{};
  ok &= Expect(parsed_image.from_json(image.to_json()) &&
                   parsed_image.type == virtualoff::ControlType::cursor_image &&
                   parsed_image.cursor_bitmap.image_id == UINT64_MAX &&
                   parsed_image.cursor_bitmap.width == 32 &&
                   parsed_image.cursor_bitmap.height == 24 &&
                   parsed_image.cursor_bitmap.hotspot_x == 6 &&
                   parsed_image.cursor_bitmap.hotspot_y == 24 &&
                   parsed_image.cursor_bitmap.scale_factor == 1.5f &&
                   parsed_image.cursor_bitmap.data == "aGVsbG8=",
               "cursor image wire metadata changed during round trip");
  ok &= Expect(parsed_image.from_json(
                   R"({"type":20,"image_id":18446744073709551615,"width":32,"height":24,"hotspot_x":-1,"hotspot_y":25,"encoding":"png","data":"AAAA"})") &&
                   parsed_image.cursor_bitmap.image_id == UINT64_MAX &&
                   parsed_image.cursor_bitmap.hotspot_x == 0 &&
                   parsed_image.cursor_bitmap.hotspot_y == 24 &&
                   parsed_image.cursor_bitmap.scale_factor == 1.0f,
               "cursor image numeric ID, optional scale or hotspot bounds changed");
  ok &= Expect(!parsed_image.from_json(
                   R"({"type":20,"image_id":"18446744073709551616","width":32,"height":24,"hotspot_x":0,"hotspot_y":0,"encoding":"png","data":"AAAA"})") &&
                   !parsed_image.from_json(
                   R"({"type":20,"image_id":"0","width":32,"height":24,"hotspot_x":0,"hotspot_y":0,"encoding":"png","data":"AAAA"})") &&
                   !parsed_image.from_json(
                   R"({"type":20,"image_id":"1","width":257,"height":24,"hotspot_x":0,"hotspot_y":0,"encoding":"png","data":"AAAA"})") &&
                   !parsed_image.from_json(
                   R"({"type":20,"image_id":"1","width":32,"height":24,"hotspot_x":0,"hotspot_y":0,"encoding":"gif","data":"AAAA"})"),
               "invalid cursor image metadata must be rejected");
  image.cursor_bitmap.data.assign(virtualoff::kMaxCursorImageBase64 + 1, 'A');
  ok &= Expect(image.to_json().empty(), "oversize cursor image must not be sent");
  const auto oversized_image =
      std::string(R"({"type":20,"image_id":"1","width":32,"height":24,"hotspot_x":0,"hotspot_y":0,"encoding":"png","data":")") +
      image.cursor_bitmap.data + R"("})";
  ok &= Expect(!parsed_image.from_json(oversized_image),
               "oversize cursor image must not be accepted");

  virtualoff::RemoteAction command{};
  command.type = virtualoff::ControlType::service_command;
  command.c.flag = virtualoff::ServiceCommandFlag::send_sas;
  virtualoff::RemoteAction parsed_command{};
  ok &= Expect(parsed_command.from_json(command.to_json()) &&
                   parsed_command.type ==
                       virtualoff::ControlType::service_command &&
                   parsed_command.c.flag ==
                       virtualoff::ServiceCommandFlag::send_sas,
               "service command JSON round trip failed");

  char display_name[] = "Built-in Display";
  char* display_names[] = {display_name};
  int left[] = {0};
  int top[] = {0};
  int right[] = {2560};
  int bottom[] = {1600};
  virtualoff::RemoteAction host{};
  host.type = virtualoff::ControlType::host_infomation;
  std::strcpy(host.i.host_name, "Test Mac");
  std::strcpy(host.i.app_version, "1.5.3-2-20260928");
  host.i.platform = virtualoff::HostPlatform::MacOS;
  host.i.host_name_size = std::strlen(host.i.host_name);
  host.i.display_list = display_names;
  host.i.display_num = 1;
  host.i.left = left;
  host.i.top = top;
  host.i.right = right;
  host.i.bottom = bottom;
  virtualoff::RemoteAction parsed_host{};
  ok &= Expect(parsed_host.from_json(host.to_json()) &&
                   parsed_host.i.display_num == 1 &&
                   std::string(parsed_host.i.host_name) == "Test Mac" &&
                   std::string(parsed_host.i.app_version) == "1.5.3-2-20260928" &&
                   parsed_host.i.platform == virtualoff::HostPlatform::MacOS &&
                   std::string(parsed_host.i.display_list[0]) ==
                       "Built-in Display" &&
                   parsed_host.i.right[0] == 2560 &&
                   parsed_host.i.bottom[0] == 1600,
               "host information JSON round trip failed");
  virtualoff::FreeRemoteAction(parsed_host);

  auto advertised = virtualoff::MakeHostInformation("Host", {}, true,
                                                   "1.5.3-20260928");
  advertised.i.supports_cursor_image = true;
  advertised.i.supports_separate_display_cursor = true;
  advertised.i.uses_wayland_pointer = true;
  ok &= Expect(parsed_host.from_json(advertised.to_json()) &&
                   std::string(parsed_host.i.app_version) == "1.5.3-20260928" &&
                   parsed_host.i.supports_cursor_image && parsed_host.i.supports_separate_display_cursor &&
                   parsed_host.i.uses_wayland_pointer,
               "host information should advertise both cursor images and the Wayland pointer");
  virtualoff::FreeRemoteAction(parsed_host);
  virtualoff::FreeRemoteAction(advertised);

  // The platform is optional metadata, not a requirement for connecting.
  for (const auto& platform : std::vector<std::string>{
           "windows", "linux", "macos", "ios", "android", "harmonyos", "unknown"}) {
    advertised = virtualoff::MakeHostInformation(
        "Host", {}, true, "1.5.3-20260928",
        virtualoff::ParseHostPlatform(platform));
    const auto message = advertised.to_json();
    ok &= Expect(message.find("\"platform\":\"" + platform + "\"") !=
                     std::string::npos,
                 "host factory must advertise the canonical platform string");
    ok &= Expect(parsed_host.from_json(message) &&
                     virtualoff::HostPlatformName(parsed_host.i.platform) == platform,
                 "host platform must survive a JSON round trip");
    virtualoff::FreeRemoteAction(parsed_host);
    virtualoff::FreeRemoteAction(advertised);
  }

  for (const auto& platform_field : std::vector<std::string>{
           "", ",\"platform\":null", ",\"platform\":123", ",\"platform\":true",
           ",\"platform\":[]", ",\"platform\":{}", ",\"platform\":\"\"",
           ",\"platform\":\"future-os\"", ",\"platform\":\"windows\\u0000extra\"",
           ",\"platform\":\"" + std::string(256, 'x') + "\""}) {
    const auto message =
        "{\"type\":3,\"host_info\":{\"host_name\":\"Legacy\","
        "\"display_num\":1,\"displays\":[{\"name\":\"Screen\",\"left\":0,"
        "\"top\":0,\"right\":1920,\"bottom\":1080}]" + platform_field + "}}";
    parsed_host.i.platform = virtualoff::HostPlatform::Windows;
    ok &= Expect(parsed_host.from_json(message) &&
                     parsed_host.i.platform == virtualoff::HostPlatform::Unknown &&
                     !parsed_host.i.supports_cursor_image && !parsed_host.i.supports_separate_display_cursor &&
                     !parsed_host.i.uses_wayland_pointer &&
                     std::string(parsed_host.i.host_name) == "Legacy" &&
                     parsed_host.i.display_num == 1 &&
                     parsed_host.i.right[0] == 1920 && parsed_host.i.bottom[0] == 1080,
                 "missing or invalid platform must be unknown without losing host info");
    virtualoff::FreeRemoteAction(parsed_host);
  }
  advertised = virtualoff::MakeHostInformation("Legacy", {}, false);
  virtualoff::RemoteAction subscription{}, decoded_subscription{};
  subscription.type = virtualoff::ControlType::display_windows;
  subscription.window_displays = {1};
  for (bool separate : {true, false}) {
    subscription.separate_display_cursor = separate;
    ok &= Expect(decoded_subscription.from_json(subscription.to_json()) &&
                     decoded_subscription.window_displays == subscription.window_displays &&
                     decoded_subscription.separate_display_cursor == separate,
                 "display subscription must preserve separate and legacy cursor modes");
  }
  ok &= Expect(advertised.i.platform == virtualoff::HostPlatform::Unknown &&
                   advertised.to_json().find("\"platform\":\"unknown\"") !=
                       std::string::npos,
               "unspecified platform must be advertised as unknown");
  virtualoff::FreeRemoteAction(advertised);

  // Missing and malformed optional versions must not break legacy host info.
  for (const auto& version_field : std::vector<std::string>{
           "", ",\"app_version\":null", ",\"app_version\":123",
           ",\"app_version\":\"\"",
           ",\"app_version\":\"1.5.3\\u0000unexpected\"",
           ",\"app_version\":\"" + std::string(64, '1') + "\""}) {
    const auto message =
        "{\"type\":3,\"host_info\":{\"host_name\":\"Legacy\","
        "\"display_num\":0,\"displays\":[]" + version_field + "}}";
    ok &= Expect(parsed_host.from_json(message) &&
                     parsed_host.i.app_version[0] == '\0',
                 "unknown optional app version should remain empty");
    virtualoff::FreeRemoteAction(parsed_host);
  }
  advertised = virtualoff::MakeHostInformation("Host", {}, false,
                                              std::string(64, '1'));
  ok &= Expect(advertised.i.app_version[0] == '\0',
               "oversized app version must not be truncated");
  virtualoff::FreeRemoteAction(advertised);

  const std::string name = "example.txt";
  const std::string payload = "VIRTUALOFF Remote wire";
  const auto encoded = virtualoff::EncodeFileChunk(
      17, 0, payload.size(), payload.data(),
      static_cast<uint32_t>(payload.size()), &name, true, true);
  virtualoff::FileChunkView chunk;
  ok &= Expect(virtualoff::DecodeFileChunk(
                   encoded.data(), encoded.size(), &chunk),
               "file chunk should decode");
  ok &= Expect(chunk.header.file_id == 17 && chunk.file_name == name &&
                   chunk.payload_size == payload.size() &&
                   std::memcmp(chunk.payload, payload.data(), payload.size()) ==
                       0,
               "file chunk round trip changed fields");
  ok &= Expect(!virtualoff::DecodeFileChunk(
                   encoded.data(), encoded.size() - 1, &chunk),
               "truncated file chunk should be rejected");
  ok &= Expect(virtualoff::EncodeFileChunk(
                   17, payload.size() + 1, payload.size(), nullptr, 0, nullptr,
                   false, false)
                   .empty(),
               "file chunk offset beyond total size should be rejected");
  ok &= Expect(virtualoff::EncodeFileChunk(
                   17, payload.size(), payload.size(), payload.data(), 1,
                   nullptr, false, false)
                   .empty(),
               "file chunk payload beyond remaining size should be rejected");
  ok &= Expect(virtualoff::EncodeFileChunk(
                   17, 0, 1, nullptr, 1, nullptr, false, false)
                   .empty(),
               "non-empty file chunk with null payload should be rejected");
  const std::string oversized_name(
      static_cast<std::size_t>(std::numeric_limits<uint16_t>::max()) + 1,
      'x');
  ok &= Expect(virtualoff::EncodeFileChunk(
                   17, 0, 0, nullptr, 0, &oversized_name, true, true)
                   .empty(),
               "oversized file name should be rejected");

  virtualoff::FileTransferAck ack{};
  ack.magic = virtualoff::kFileAckMagic;
  ack.file_id = 17;
  ack.acked_offset = payload.size();
  ack.total_size = payload.size();
  ack.flags = 1;
  const auto encoded_ack = virtualoff::EncodeFileTransferAck(ack);
  virtualoff::FileTransferAck decoded_ack{};
  ok &= Expect(virtualoff::DecodeFileTransferAck(
                   encoded_ack.data(), encoded_ack.size(), &decoded_ack) &&
                   decoded_ack.file_id == ack.file_id &&
                   decoded_ack.acked_offset == ack.acked_offset &&
                   decoded_ack.flags == ack.flags,
               "file acknowledgement round trip failed");
  ok &= Expect(!virtualoff::DecodeFileTransferAck(
                   encoded_ack.data(), encoded_ack.size() - 1, &decoded_ack),
               "short file acknowledgement should be rejected");
  auto invalid_ack = encoded_ack;
  virtualoff::FileTransferAck invalid_ack_value = ack;
  invalid_ack_value.acked_offset = invalid_ack_value.total_size + 1;
  invalid_ack =
      virtualoff::EncodeFileTransferAck(invalid_ack_value);
  ok &= Expect(!virtualoff::DecodeFileTransferAck(
                   invalid_ack.data(), invalid_ack.size(), &decoded_ack),
               "file acknowledgement beyond total size should be rejected");

  ok &= Expect(std::string(virtualoff::kControlStream) ==
                       "control_data" &&
                   std::string(virtualoff::kFileFeedbackStream) ==
                       "file_feedback",
               "stream names changed");
  ok &= Expect(virtualoff::MakeDisplayStreamId(0) == "Display1" &&
                   virtualoff::MakeDisplayStreamId(2) == "Display3" &&
                   virtualoff::IsRegisteredDisplayStreamId("Display2", 2) &&
                   !virtualoff::IsRegisteredDisplayStreamId("Display3", 2),
               "display stream identifiers changed");
  ok &= Expect(virtualoff::ResolveDisplayStreamId(nullptr, 1) == "Display1" &&
                   virtualoff::ResolveDisplayStreamId("invalid", 3, 1) ==
                       "Display2",
               "display stream fallback changed");

  // Рисование поверх экрана клиента (docs/specs/2026-12-15-session-tools.md).
  {
    using virtualoff::AnnotationMessage;
    using virtualoff::AnnotationOp;
    using virtualoff::ParseAnnotationMessage;
    AnnotationMessage message;
    ok &= Expect(ParseAnnotationMessage(
                     R"({"type":"annotation","version":1,"op":"stroke","id":7,"display":1,)"
                     R"("color":"#00A35E","width":6,"done":true,"points":[[0,0],[0.5,0.25],[1,1]]})",
                     &message) &&
                     message.op == AnnotationOp::stroke && message.id == 7 &&
                     message.display == 1 && message.color == 0x00A35E &&
                     message.width == 6 && message.done &&
                     message.points.size() == 3 && message.points[1].x == 0.5f &&
                     message.points[1].y == 0.25f,
                 "annotation stroke should parse");
    ok &= Expect(ParseAnnotationMessage(R"({"type":"annotation","version":1,"op":"hello"})", &message) &&
                     message.op == AnnotationOp::hello,
                 "annotation hello should parse");
    ok &= Expect(ParseAnnotationMessage(R"({"type":"annotation","version":1,"op":"clear"})", &message) &&
                     message.op == AnnotationOp::clear,
                 "annotation clear should parse");
    const char* rejected[] = {
        "not json",
        R"({"type":"web_qos","version":1,"op":"clear"})",
        R"({"type":"annotation","version":2,"op":"clear"})",
        R"({"type":"annotation","version":1,"op":"erase"})",
        R"({"type":"annotation","version":1,"op":"stroke","id":1,"display":0,"color":"red","width":4,"points":[[0,0]]})",
        R"({"type":"annotation","version":1,"op":"stroke","id":1,"display":0,"color":"#FF0000","width":40,"points":[[0,0]]})",
        R"({"type":"annotation","version":1,"op":"stroke","id":1,"display":99,"color":"#FF0000","width":4,"points":[[0,0]]})",
        R"({"type":"annotation","version":1,"op":"stroke","id":1,"display":0,"color":"#FF0000","width":4,"points":[[1.5,0]]})",
        R"({"type":"annotation","version":1,"op":"stroke","id":1,"display":0,"color":"#FF0000","width":4,"points":[[0]]})",
        R"({"type":"annotation","version":1,"op":"stroke","id":1,"display":0,"color":"#FF0000","width":4,"points":[]})",
    };
    for (const char* json : rejected)
      ok &= Expect(!ParseAnnotationMessage(json, &message), json);
    std::string many = R"({"type":"annotation","version":1,"op":"stroke","id":1,"display":0,"color":"#FF0000","width":4,"points":[)";
    for (int i = 0; i < 257; ++i) many += (i ? ",[0,0]" : "[0,0]");
    many += "]}";
    ok &= Expect(!ParseAnnotationMessage(many, &message), "too many annotation points should be rejected");
    ok &= Expect(virtualoff::LooksLikeAnnotation(R"({"type":"annotation"})") &&
                     !virtualoff::LooksLikeAnnotation(R"({"type":8})"),
                 "annotation quick check changed");
    ok &= Expect(virtualoff::AnnotationStatusJson(true) ==
                     R"({"supported":true,"type":"annotation_status","version":1})",
                 "annotation status format changed");
  }
  return ok ? 0 : 1;
}
