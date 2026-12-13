// VIRTUALOFF: networks from which new devices may register.
//
// Registration (a new device ID) is accepted only from the listed networks.
// Devices that are already registered keep logging in from anywhere.
// An empty list keeps the original behaviour: registration is open.
#ifndef REGISTRATION_POLICY_H_
#define REGISTRATION_POLICY_H_

#include <array>
#include <cstdint>
#include <string>
#include <vector>

class RegistrationPolicy {
 public:
  // Comma-separated IPv4/IPv6 addresses or CIDR networks, e.g.
  // "10.0.0.0/8,192.168.1.0/24,fd00::/8". Throws std::invalid_argument
  // on any malformed item, so a typo stops the server at startup.
  static RegistrationPolicy Parse(const std::string& spec);

  bool IsOpen() const { return networks_.empty(); }
  bool Allows(const std::string& source_address) const;
  std::string Describe() const;

 private:
  struct Network {
    std::array<uint8_t, 16> bytes{};
    bool v6 = false;
    int prefix = 0;
    std::string text;
  };

  std::vector<Network> networks_;
};

#endif
