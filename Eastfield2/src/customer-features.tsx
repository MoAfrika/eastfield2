import { useEffect, useRef, useState } from "react";
type Item = Record<string, any>;
type Api = (path: string, body?: any) => Promise<any>;
export function CustomerFeatures({
  page,
  user,
  data,
  api,
  refresh,
  repeat,
}: {
  page: string;
  user: Item | null;
  data: Item | null;
  api: Api;
  refresh: () => Promise<void>;
  repeat: (b: Item) => void;
}) {
  const [queue, setQueue] = useState<Item | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [code, setCode] = useState("");
  const [booking, setBooking] = useState("");
  const [photos, setPhotos] = useState<Item[]>([]);
  const [busy, setBusy] = useState(false);
  const [alerts, setAlerts] = useState(false);
  const seen = useRef(new Set<string>());
  const photoRequest = useRef(0);
  const washes: Item[] = data?.bookings || [];
  const customer = user?.role === "customer";
  const ready = customer ? washes.filter((b) => b.status === "Ready") : [];
  useEffect(() => {
    seen.current.clear();
    photoRequest.current++;
    setBooking("");
    setPhotos([]);
    setAlerts(false);
  }, [user?.id]);
  useEffect(() => {
    if (page !== "home") return;
    let live = true;
    const update = () => {
      if (!document.hidden && navigator.onLine)
        api("/queue-estimate")
          .then((q) => {
            if (live) setQueue(q);
          })
          .catch(() => {
            if (live) setQueue(null);
          });
    };
    update();
    const timer = setInterval(update, 30000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [api, page]);
  useEffect(() => {
    if (!customer) return;
    for (const b of ready) {
      if (seen.current.has(b.id)) continue;
      seen.current.add(b.id);
      if (
        alerts &&
        "Notification" in window &&
        Notification.permission === "granted"
      ) {
        try {
          new Notification("Your car is ready", {
            body: `${b.vehicle_label} is ready for collection at Eastfield.`,
            tag: b.id,
          });
        } catch {
          /* Persistent in-app alerts remain available on browsers without desktop notifications. */
        }
      }
    }
  }, [data, alerts, customer]);
  async function act(f: () => Promise<void>) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await f();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Please try again.");
    } finally {
      setBusy(false);
    }
  }
  async function loadPhotos(id: string) {
    const request = ++photoRequest.current;
    setPhotos([]);
    setBooking(id);
    if (!id) return;
    try {
      const result = await api("/booking/photos?id=" + encodeURIComponent(id));
      if (request === photoRequest.current) setPhotos(result.photos);
    } catch (e) {
      if (request === photoRequest.current)
        setError(e instanceof Error ? e.message : "Unable to load photos");
    }
  }
  async function upload(file: File, stage: string) {
    const id = booking;
    await act(async () => {
      const bitmap = await createImageBitmap(file);
      const scale = Math.min(1, 1000 / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      canvas
        .getContext("2d")!
        .drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      bitmap.close();
      const image = canvas.toDataURL("image/jpeg", 0.7);
      if (image.length > 466690)
        throw new Error("This photo is too large. Choose a smaller photo.");
      await api("/booking/photo", { id, stage, image });
      await loadPhotos(id);
      setMessage("Photo saved for the customer.");
    });
  }
  const latest = washes.find((b) => b.status === "Completed");
  return (
    <div className="customer-features">
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {message && <p role="status">{message}</p>}
      {page === "home" && (
        <section className="panel feature-panel">
          <h3>Plan your visit</h3>
          {queue ? (
            <>
              <p>
                {queue.open
                  ? `Estimated wait: ${queue.minutes === 0 ? "a bay may be available" : `about ${queue.minutes} minutes`}`
                  : "Currently outside opening hours"}
              </p>
              <small>
                {queue.waiting} washes in progress. Estimate updates every 30
                seconds; walk-ins, booked slots and overruns may affect your
                wait. Confirm your time when booking.
              </small>
            </>
          ) : (
            <p>Queue estimate temporarily unavailable.</p>
          )}
          {customer && latest && (
            <button onClick={() => repeat(latest)}>
              Book my usual · {latest.service_name}
            </button>
          )}
        </section>
      )}
      {customer && (
        <section className="feature-alerts" aria-live="polite">
          {ready.map((b) => (
            <p key={b.id}>
              <strong>Your car is ready for collection.</strong>{" "}
              {b.vehicle_label} · {b.reference}
            </p>
          ))}
          {["home", "washes"].includes(page) && "Notification" in window && (
            <button
              className="secondary"
              onClick={() =>
                act(async () => {
                  const permission = await Notification.requestPermission();
                  setAlerts(permission === "granted");
                  setMessage(
                    permission === "granted"
                      ? "Ready alerts enabled while this app stays open."
                      : "Browser alerts were not enabled. Ready alerts still appear here.",
                  );
                })
              }
            >
              {alerts
                ? "Browser ready alerts enabled"
                : "Enable browser ready alerts"}
            </button>
          )}
        </section>
      )}
      {customer && page === "rewards" && (
        <section className="panel feature-panel">
          <h3>Bring a friend. Both get 10% off.</h3>
          <p>
            Share your code: <code>{user.id}</code>
          </p>
          <button
            className="secondary"
            onClick={() =>
              act(async () => {
                await navigator.clipboard.writeText(user.id);
                setMessage("Referral code copied.");
              })
            }
          >
            Copy referral code
          </button>
          <p>
            Your friend must enter this code before their first booking. Both
            vouchers unlock after their first completed, paid wash. One referral
            per new customer. Refunds invalidate unused referral vouchers.
            Referral vouchers are separate from your 10-wash reward.
          </p>
          {!data?.referral && !washes.length && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                act(async () => {
                  await api("/referral", { code });
                  await refresh();
                  setMessage(
                    "Friend linked. Complete and pay for your first wash to unlock the vouchers.",
                  );
                });
              }}
            >
              <label>
                Have a friend's code?
                <input
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  required
                />
              </label>
              <button disabled={busy}>Link friend</button>
            </form>
          )}
          <h4>Your available vouchers</h4>
          {data?.vouchers?.length ? (
            data.vouchers.map((v: Item) => (
              <p key={v.code}>
                <code>{v.code}</code> · {v.discount}% off{" "}
                <button
                  className="text-button"
                  onClick={() =>
                    act(async () => {
                      await navigator.clipboard.writeText(v.code);
                      setMessage(
                        "Voucher copied. Paste into the promo field when booking.",
                      );
                    })
                  }
                >
                  Copy
                </button>
              </p>
            ))
          ) : (
            <p>No referral vouchers yet.</p>
          )}
        </section>
      )}
      {user && ["washes", "bookings", "queue"].includes(page) && (
        <section className="panel feature-panel">
          <h3>Before & after</h3>
          <label>
            Choose a wash
            <select
              value={booking}
              disabled={busy}
              onChange={(e) => loadPhotos(e.target.value)}
            >
              <option value="">Select a booking</option>
              {washes.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.reference} · {b.vehicle_label}
                </option>
              ))}
            </select>
          </label>
          {booking && (
            <>
              <div className="wash-photos">
                {["before", "after"].map((stage) => (
                  <div key={stage}>
                    <h4>
                      {stage === "before"
                        ? "Before the wash"
                        : "After the wash"}
                    </h4>
                    {photos.find((p) => p.stage === stage) ? (
                      <img
                        src={photos.find((p) => p.stage === stage)!.image}
                        alt={`${stage} wash vehicle condition`}
                      />
                    ) : (
                      <p>No photo yet.</p>
                    )}
                    {!customer && (
                      <label>
                        Upload {stage} photo
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          disabled={busy}
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            e.target.value = "";
                            if (f) upload(f, stage);
                          }}
                        />
                      </label>
                    )}
                  </div>
                ))}
              </div>
              <small>
                Photos are visible only to the booking customer and authorised
                wash staff. Avoid including faces or personal documents.
              </small>
            </>
          )}
        </section>
      )}
    </div>
  );
}
