// The recorder's own dish/router traffic. It rides this machine's Wi-Fi, so the
// router bills it to this machine's roster row; the client poll subtracts it
// there so the user isn't charged for Skywatch's polling.

export interface ByteCounts {
  receivedBytes: number;
  sentBytes: number;
}

let pending: ByteCounts = { receivedBytes: 0, sentBytes: 0 };

/** Add traffic made on the user's behalf: the recorder's own calls, and the
 *  dashboard's calls that the host proxies through this process. */
export function recordSelfTraffic(bytes: ByteCounts): void {
  pending.receivedBytes += bytes.receivedBytes;
  pending.sentBytes += bytes.sentBytes;
}

/** Everything counted since the last call, and start again from zero. */
export function takePendingSelfTraffic(): ByteCounts {
  const taken = pending;
  pending = { receivedBytes: 0, sentBytes: 0 };
  return taken;
}
