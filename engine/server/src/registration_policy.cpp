// VIRTUALOFF: networks from which new devices may register.
#include "registration_policy.h"

#include <algorithm>
#include <asio/ip/address.hpp>
#include <stdexcept>

namespace {

std::string Trim(const std::string& value) {
  const auto first = value.find_first_not_of(" \t");
  if (first == std::string::npos) return "";
  const auto last = value.find_last_not_of(" \t");
  return value.substr(first, last - first + 1);
}

// Parses an address, folding IPv4-mapped IPv6 into IPv4. Returns false on error.
bool ParseAddress(const std::string& text, std::array<uint8_t, 16>& bytes, bool& v6) {
  asio::error_code error;
  auto address = asio::ip::make_address(text, error);
  if (error) return false;
  if (address.is_v6() && address.to_v6().is_v4_mapped())
    address = asio::ip::make_address_v4(asio::ip::v4_mapped, address.to_v6());
  bytes.fill(0);
  v6 = address.is_v6();
  if (v6) {
    const auto raw = address.to_v6().to_bytes();
    std::copy(raw.begin(), raw.end(), bytes.begin());
  } else {
    const auto raw = address.to_v4().to_bytes();
    std::copy(raw.begin(), raw.end(), bytes.begin());
  }
  return true;
}

int ParsePrefix(const std::string& text, int max_prefix) {
  if (text.empty() || text.size() > 3) return -1;
  int value = 0;
  for (char c : text) {
    if (c < '0' || c > '9') return -1;
    value = value * 10 + (c - '0');
  }
  return value <= max_prefix ? value : -1;
}

bool PrefixMatches(const std::array<uint8_t, 16>& network,
                   const std::array<uint8_t, 16>& address, int prefix) {
  const int full_bytes = prefix / 8;
  for (int i = 0; i < full_bytes; ++i)
    if (network[i] != address[i]) return false;
  const int rest = prefix % 8;
  if (rest == 0) return true;
  const auto mask = static_cast<uint8_t>(0xFF << (8 - rest));
  return (network[full_bytes] & mask) == (address[full_bytes] & mask);
}

}  // namespace

RegistrationPolicy RegistrationPolicy::Parse(const std::string& spec) {
  RegistrationPolicy policy;
  if (Trim(spec).empty()) return policy;

  size_t start = 0;
  while (true) {
    const auto comma = spec.find(',', start);
    const auto length = comma == std::string::npos ? std::string::npos : comma - start;
    const auto item = Trim(spec.substr(start, length));
    if (item.empty()) throw std::invalid_argument("empty network in registration allowlist");

    Network network;
    network.text = item;
    const auto slash = item.find('/');
    if (!ParseAddress(item.substr(0, slash), network.bytes, network.v6))
      throw std::invalid_argument("invalid address in registration allowlist: " + item);
    const int max_prefix = network.v6 ? 128 : 32;
    network.prefix = slash == std::string::npos
                         ? max_prefix
                         : ParsePrefix(item.substr(slash + 1), max_prefix);
    if (network.prefix < 0)
      throw std::invalid_argument("invalid prefix in registration allowlist: " + item);
    policy.networks_.push_back(network);

    if (comma == std::string::npos) break;
    start = comma + 1;
  }
  return policy;
}

bool RegistrationPolicy::Allows(const std::string& source_address) const {
  if (IsOpen()) return true;
  std::array<uint8_t, 16> bytes{};
  bool v6 = false;
  if (!ParseAddress(source_address, bytes, v6)) return false;
  for (const auto& network : networks_)
    if (network.v6 == v6 && PrefixMatches(network.bytes, bytes, network.prefix)) return true;
  return false;
}

std::string RegistrationPolicy::Describe() const {
  if (IsOpen()) return "open";
  std::string text;
  for (const auto& network : networks_) {
    if (!text.empty()) text += ",";
    text += network.text;
  }
  return text;
}
