const { isPrivateAddress } = require("../src/utils/urlSecurity");

test.each([
  "127.0.0.1",
  "10.1.2.3",
  "169.254.169.254",
  "192.168.0.1",
  "::1",
  "::ffff:127.0.0.1",
  "::ffff:7f00:1",
  "fd00:ec2::254",
  "fe80::1",
  "ff02::1"
])("blocks non-public destination address %s", (address) => {
  expect(isPrivateAddress(address)).toBe(true);
});

test.each(["8.8.8.8", "2606:4700:4700::1111"])(
  "allows global unicast destination address %s",
  (address) => {
    expect(isPrivateAddress(address)).toBe(false);
  }
);
