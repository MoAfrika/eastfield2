import { randomUUID } from "node:crypto";
import { one, type Database } from "./db.js";
export const settings = {
  brand: "Eastfield Car Wash",
  open: 8,
  close: 17,
  capacity: 3,
  buffer: 10,
  cancelHours: 2,
  loyaltyTarget: 10,
  suvSurcharge: 3000,
  address: "Cnr Kukuku and Red Square Road, Ext 23, Vosloorus, 1475",
  phone: "",
  closedDates: [],
  payOnArrival: true,
  vatRegistered: false,
};
export const services = [
  [
    "exterior",
    "Exterior wash",
    "A fresh finish. Hand wash, rinse and dry.",
    8000,
    30,
    false,
  ],
  [
    "signature",
    "Wash & vacuum",
    "Our everyday favourite. Outside shine, inside fresh.",
    14000,
    50,
    false,
  ],
  [
    "valet",
    "Full valet",
    "The complete reset. Detailed, polished, ready.",
    35000,
    120,
    false,
  ],
  [
    "interior",
    "Interior deep clean",
    "Seats, carpets and the corners that matter.",
    28000,
    100,
    false,
  ],
  ["tyres", "Tyre shine", "That just-finished look.", 2500, 10, true],
  [
    "upholstery",
    "Upholstery treatment",
    "Extra care for fabric seats.",
    8000,
    30,
    true,
  ],
];
export async function seed(db: Database, demo: boolean) {
  await db.transaction(async (q) => {
    await q.query("LOCK TABLE locations IN EXCLUSIVE MODE");
    if (await one(q, "SELECT id FROM locations LIMIT 1")) return;
    await q.query("INSERT INTO locations VALUES ($1,$2,$3)", [
      "main",
      settings.brand,
      settings,
    ]);
    for (const [id, name, description, price, duration, extra] of services)
      await q.query(
        "INSERT INTO services(id,location_id,name,description,price,duration,extra) VALUES($1,$2,$3,$4,$5,$6,$7)",
        [id, "main", name, description, price, duration, extra],
      );
    if (!demo) return;
    for (const [id, name, role] of [
      ["demo-customer", "Thabo", "customer"],
      ["demo-other", "Lerato", "customer"],
      ["demo-staff", "Neo", "staff"],
      ["demo-admin", "Eastfield Admin", "admin"],
    ])
      await q.query(
        "INSERT INTO profiles(id,location_id,email,name,role) VALUES($1,$2,$3,$4,$5)",
        [id, "main", id + "@example.invalid", name, role],
      );
    await q.query(
      "INSERT INTO vehicles VALUES('demo-car','demo-customer','Volkswagen','Polo','White','DEMO 01 GP','standard'),('demo-car2','demo-other','Toyota','Fortuner','Silver','DEMO 02 GP','suv')",
    );
    await q.query("INSERT INTO promotions VALUES('FRESH10',10,true)");
    const date = new Date(Date.now() + 7200000).toISOString().slice(0, 10);
    const examples = [
      [
        "demo-customer",
        "demo-car",
        "signature",
        "Wash & vacuum",
        "Volkswagen Polo · DEMO 01 GP",
        "09:00",
        "Completed",
        "paid",
        14000,
        50,
        1,
      ],
      [
        "demo-other",
        "demo-car2",
        "valet",
        "Full valet",
        "Toyota Fortuner · DEMO 02 GP",
        "11:00",
        "Washing",
        "unpaid",
        38000,
        120,
        2,
      ],
      [
        "demo-customer",
        "demo-car",
        "exterior",
        "Exterior wash",
        "Volkswagen Polo · DEMO 01 GP",
        "14:00",
        "Booked",
        "unpaid",
        8000,
        30,
        1,
      ],
    ];
    for (let i = 0; i < examples.length; i++) {
      const [uid, vid, sid, sn, vl, t, st, ps, total, dur, bay] = examples[i];
      const start = new Date(`${date}T${t}:00+02:00`),
        end = new Date(+start + (Number(dur) + 10) * 60000),
        id = "sample-" + i;
      await q.query(
        `INSERT INTO bookings(id,reference,location_id,user_id,vehicle_id,service_id,service_name,vehicle_label,start_at,end_at,status,payment_status,total,duration,bay,idempotency_key,request_hash) VALUES($1,$2,'main',$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$1,'seed')`,
        [
          id,
          "EF-DEMO" + i,
          uid,
          vid,
          sid,
          sn,
          vl,
          start,
          end,
          st,
          ps,
          total,
          dur,
          bay,
        ],
      );
      await q.query(
        "INSERT INTO status_events(id,booking_id,actor_id,status) VALUES($1,$2,$3,$4)",
        [randomUUID(), id, "demo-staff", st],
      );
      if (ps === "paid") {
        await q.query(
          "INSERT INTO payments(id,booking_id,provider,provider_ref,amount,status,paid_at) VALUES($1,$2,'demo',$1,$3,'paid',now())",
          [randomUUID(), id, total],
        );
        await q.query(
          "INSERT INTO loyalty_transactions VALUES($1,$2,$3,'earn',1,now())",
          [randomUUID(), uid, id],
        );
      }
    }
  });
}
