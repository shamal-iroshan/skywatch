// Encoding a SpaceX.API.Device.Request by hand. Every request we send is a
// single oneof sub-message selected by field number, so no schema is needed.
// Never send get_ping (1009): polling it rebooted the router (see README).

/** Protobuf base-128 varint. */
export function encodeVarint(value: number): number[] {
  const bytes: number[] = [];
  let remaining = value;
  while (remaining > 0x7f) {
    bytes.push((remaining & 0x7f) | 0x80);
    remaining = Math.floor(remaining / 128);
  }
  bytes.push(remaining);
  return bytes;
}

/**
 * A Request whose oneof selects `fieldNumber`, carrying `subMessageBytes`
 * (empty for the plain getters). Sub-messages must be under 128 bytes, since
 * the length is written as one byte; every request we send is.
 */
export function encodeOneofRequest(
  fieldNumber: number,
  subMessageBytes: number[] = [],
): Uint8Array {
  if (subMessageBytes.length > 0x7f) throw new Error("sub-message too long for a one-byte length");
  const LENGTH_DELIMITED_WIRE_TYPE = 2;
  const fieldTag = (fieldNumber << 3) | LENGTH_DELIMITED_WIRE_TYPE;
  return new Uint8Array([...encodeVarint(fieldTag), subMessageBytes.length, ...subMessageBytes]);
}
