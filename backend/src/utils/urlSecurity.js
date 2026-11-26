const dns = require("dns").promises;
const net = require("net");

function isPrivateAddress(address) {
  if (net.isIPv4(address)) {
    const [a, b, c] = address.split(".").map(Number);
    return a === 10 || a === 127 || a === 0 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 192 && b === 0) ||
      (a === 198 && (b === 18 || b === 19)) ||
      a >= 224;
  }
  if (net.isIPv6(address)) {
    const normalized = address.toLowerCase();
    const groups = expandIPv6(normalized);
    if (!groups) return true;
    const firstGroup = parseInt(groups[0], 16);
    const globalUnicast = firstGroup >= 0x2000 && firstGroup <= 0x3fff;
    return !globalUnicast ||
      normalized.startsWith("2001:db8:") ||
      normalized.startsWith("2001:0:") ||
      normalized.startsWith("2002:");
  }
  return true;
}

function expandIPv6(address) {
  let value = address.split("%")[0];
  if (value.includes(".")) {
    const lastColon = value.lastIndexOf(":");
    const ipv4 = value.slice(lastColon + 1).split(".").map(Number);
    if (ipv4.length !== 4 || ipv4.some((part) => part < 0 || part > 255)) return null;
    const high = ((ipv4[0] << 8) | ipv4[1]).toString(16);
    const low = ((ipv4[2] << 8) | ipv4[3]).toString(16);
    value = `${value.slice(0, lastColon + 1)}${high}:${low}`;
  }
  const halves = value.split("::");
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(":") : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const missing = 8 - left.length - right.length;
  if ((halves.length === 1 && missing !== 0) || missing < 0) return null;
  return [...left, ...Array(missing).fill("0"), ...right];
}

function destinationError(message, code = "ERR_DESTINATION_REJECTED") {
  const error = new Error(message);
  error.code = code;
  return error;
}

async function resolveDestinationUrl(value) {
  let url;
  try { url = new URL(value); } catch { throw destinationError("Invalid destination URL"); }

  const isDev = process.env.NODE_ENV !== "production";
  if (url.protocol !== "https:" && !(isDev && url.protocol === "http:")) {
    throw destinationError("Destination URL must use HTTPS");
  }
  if (url.username || url.password) {
    throw destinationError("Destination URL must not contain credentials");
  }

  const hostname = url.hostname.replace(/^\[|\]$/g, "");
  if (hostname === "localhost" || hostname.endsWith(".localhost")) {
    if (!isDev) throw destinationError("Localhost destinations are not allowed");
  }

  let addresses;
  try { addresses = await dns.lookup(hostname, { all: true, verbatim: true }); }
  catch { throw destinationError("Destination hostname could not be resolved", "ERR_DNS"); }
  if (!addresses.length) throw destinationError("Destination hostname could not be resolved", "ERR_DNS");

  for (const item of addresses) {
    if (isPrivateAddress(item.address) && !(isDev && (
      net.isIPv4(item.address) && item.address.startsWith("127.") ||
      item.address === "::1"
    ))) {
      throw destinationError("Destination resolves to a blocked network address");
    }
  }
  return { normalizedUrl: url.toString(), addresses };
}

async function validateDestinationUrl(value) {
  const resolved = await resolveDestinationUrl(value);
  return resolved.normalizedUrl;
}

module.exports = { isPrivateAddress, validateDestinationUrl, resolveDestinationUrl };
