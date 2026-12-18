/*
 * @Author: DI JUNKUN
 * @Date: 2026-12-09
 * Copyright (c) 2026 by DI JUNKUN, All Rights Reserved.
 */

#ifndef _HTTPS_PROXY_H_
#define _HTTPS_PROXY_H_

#include <functional>
#include <string>

namespace virtualoff {
struct HttpProxyRoute {
  std::string url, username, password;
  bool valid = true;
};
struct HttpProxyResult {
  bool ok = false;
  bool certificate_error = false;
  long status = 0;
  long connect_status = 0;
};
HttpProxyResult GetViaProxy(const HttpProxyRoute& proxy, const std::string& url,
    bool redirects, long timeout_seconds, const std::function<bool(const char*, size_t)>& receive,
    const std::function<bool()>& cancelled = {});
// VIRTUALOFF: POST с телом JSON, без перенаправлений. status заполняется и при
// ответах 4xx (ok тогда false); status 0 — до сервера не дошли.
HttpProxyResult PostJsonViaProxy(const HttpProxyRoute& proxy, const std::string& url,
    const std::string& body, long timeout_seconds,
    const std::function<bool(const char*, size_t)>& receive);
}  // namespace virtualoff
#endif
