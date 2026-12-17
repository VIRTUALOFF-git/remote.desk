#include "features/one_time/one_time_redeem.h"

#include <httplib.h>

#include <chrono>

#include "features/one_time/one_time_code.h"
#include "rd_log.h"

#ifndef VIRTUALOFF_SERVICE_URL
#define VIRTUALOFF_SERVICE_URL ""
#endif

namespace virtualoff {
namespace one_time {
namespace {

constexpr std::size_t kMaxReplyBytes = 64 * 1024;
constexpr long kProxyTimeoutSeconds = 20;

HttpReply PostDirect(const Endpoint& endpoint, const std::string& body) {
  httplib::Client client(endpoint.origin);
  client.set_connection_timeout(5);
  client.set_read_timeout(10);
  client.set_write_timeout(5);
  client.set_max_timeout(std::chrono::seconds(20));
  client.set_follow_location(false);
  const auto result = client.Post(endpoint.path, body, "application/json");
  HttpReply reply;
  if (!result) {
    LOG_WARN("One-time code: service request failed: {}", httplib::to_string(result.error()));
    return reply;
  }
  reply.status = result->status;
  if (result->body.size() <= kMaxReplyBytes) reply.body = result->body;
  return reply;
}

HttpReply PostViaProxy(const Endpoint& endpoint, const std::string& body,
                       const HttpProxyRoute& proxy) {
  HttpReply reply;
  const auto result = PostJsonViaProxy(proxy, endpoint.origin + endpoint.path, body,
      kProxyTimeoutSeconds, [&reply](const char* bytes, size_t size) {
        if (size > kMaxReplyBytes - reply.body.size()) return false;
        reply.body.append(bytes, size);
        return true;
      });
  reply.status = static_cast<int>(result.status);
  if (reply.status == 0) {
    LOG_WARN("One-time code: proxied service request failed, CONNECT={}", result.connect_status);
  }
  return reply;
}

}  // namespace

std::string_view ServiceUrl() { return VIRTUALOFF_SERVICE_URL; }

HttpReply PostRedeem(const std::string& body, const HttpProxyRoute& proxy) {
  const auto endpoint = RedeemEndpoint(ServiceUrl());
  if (!endpoint) {
    LOG_WARN("One-time code: the program was built without a valid service address");
    return {};
  }
  if (!proxy.valid) {
    LOG_WARN("One-time code: proxy settings are invalid, request not sent");
    return {};
  }
  return proxy.url.empty() ? PostDirect(*endpoint, body) : PostViaProxy(*endpoint, body, proxy);
}

}  // namespace one_time
}  // namespace virtualoff
