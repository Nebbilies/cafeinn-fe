import {
  rentalStatus,
  type FixtureOrder,
} from "../../room-bookings/fixture.ts";
import { DEFAULT_FIXTURE_PREPARATION_WAIT_THRESHOLD_MINUTES } from "../constants/preparation.constants.ts";
import type { PosFixtureState } from "../api/pos-fixture-state.ts";
import type { MenuCategory, MenuItem } from "../schemas/order.schema.ts";

/**
 * Temporary business values. The backend owns every one of them; they are collected here so they
 * can be replaced in one place. See "Backend gaps" in docs/pos-and-preparation.md.
 */
export const posFixturePolicy = {
  /** `NGUONG_CHO_MON_PHUT`, ERD default (D16). */
  waitThresholdMinutes: DEFAULT_FIXTURE_PREPARATION_WAIT_THRESHOLD_MINUTES,
  maxLineQuantity: 99,
  maxNoteLength: 255,
};

export type PosFixturePolicy = typeof posFixturePolicy;

/** Session storage key of the "no open shift" demo flag (D20). */
export const fixtureShiftStorageKey = "cafeinn.fixture.shift";

export type FixtureArea = {
  id: number;
  name: string;
  kind: "REGULAR" | "ACOUSTIC";
  status: "ACTIVE" | "INACTIVE";
};
export type FixtureTable = {
  id: number;
  code: string;
  seats: number;
  areaId: number;
  status: "ACTIVE" | "INACTIVE";
  occupancy: "VACANT" | "OCCUPIED";
  visitId?: number;
};
/** CHI_TIET_DON: one sent line with its price snapshot and counts. */
export type FixtureOrderLine = {
  id: number;
  orderId: number;
  menuItemId: number;
  name: string;
  quantity: number;
  preparedQuantity: number;
  cancelledQuantity: number;
  unitPrice: number;
  notes: string | null;
  createdAt: string;
};
/** KHOAN_PHU_THU assigned to an order (from an event check-in, outside this scope). */
export type FixtureSurcharge = {
  id: number;
  orderId: number;
  label: string;
  unitPrice: number;
  quantity: number;
};

// Categories and products from the Figma MenuBrowser (BH03), without "Hay gọi" (D18).
export const fixtureMenuCategories: MenuCategory[] = [
  "Cà phê",
  "Trà trái cây",
  "Trà sữa",
  "Matcha & cacao",
  "Nước ép",
  "Sinh tố",
  "Đá xay",
  "Soda & nước",
  "Bánh ngọt",
  "Bánh mì & mặn",
  "Ăn nhẹ",
  "Món chính",
].map((name, index) => ({ id: index + 1, name }));

type ProductRow = [name: string, price: number, status?: MenuItem["status"]];

const productsByCategory: ProductRow[][] = [
  [
    ["Cà phê sữa", 35_000],
    ["Cà phê đen", 30_000],
    ["Bạc xỉu", 39_000],
    ["Cà phê muối", 45_000],
    ["Cà phê dừa", 49_000],
    ["Cà phê trứng", 49_000],
    ["Espresso", 35_000],
    ["Americano", 39_000],
    ["Latte", 49_000],
    ["Cappuccino", 49_000],
    ["Mocha", 55_000],
    ["Cold brew", 45_000, "DISCONTINUED"],
  ],
  [
    ["Trà đào", 45_000],
    ["Trà vải", 45_000],
    ["Trà sen vàng", 49_000],
    ["Trà cam quế", 49_000],
    ["Trà chanh", 30_000],
    ["Trà tắc", 30_000],
    ["Trà dâu", 49_000],
    ["Trà xoài", 49_000],
    ["Trà ổi hồng", 45_000, "OUT_OF_STOCK"],
  ],
  [
    ["Trà sữa truyền thống", 39_000],
    ["Trà sữa ô long", 44_000],
    ["Trà sữa lài", 49_000],
    ["Trà sữa hồng trà", 54_000],
    ["Trà sữa khoai môn", 39_000],
    ["Sữa tươi trân châu", 49_000],
  ],
  [
    ["Matcha latte", 39_000, "OUT_OF_STOCK"],
    ["Matcha dâu", 44_000],
    ["Matcha dừa", 49_000],
    ["Hojicha latte", 49_000],
    ["Cacao nóng", 54_000],
    ["Cacao đá", 39_000],
  ],
  [
    ["Nước ép cam", 39_000],
    ["Nước ép táo", 44_000],
    ["Nước ép ổi", 49_000],
    ["Nước ép dưa hấu", 39_000],
    ["Nước ép cà rốt", 44_000],
  ],
  [
    ["Sinh tố bơ", 39_000],
    ["Sinh tố xoài", 44_000],
    ["Sinh tố dâu", 49_000],
    ["Sinh tố chuối", 44_000],
  ],
  [
    ["Cà phê đá xay", 39_000],
    ["Matcha đá xay", 44_000],
    ["Socola đá xay", 49_000],
    ["Cookie đá xay", 54_000],
  ],
  [
    ["Soda chanh", 39_000],
    ["Soda dâu", 44_000],
    ["Nước suối", 15_000],
    ["Coca-Cola", 25_000],
    ["Tonic", 35_000],
  ],
  [
    ["Tiramisu", 39_000],
    ["Cheesecake", 44_000],
    ["Bánh mousse dâu", 49_000],
    ["Brownie", 54_000],
    ["Bánh flan", 25_000],
  ],
  [
    ["Croissant bơ", 35_000],
    ["Croissant trứng", 45_000],
    ["Sandwich gà", 55_000],
    ["Bánh mì ốp la", 35_000],
    ["Bánh mì thịt", 45_000],
  ],
  [
    ["Khoai tây chiên", 35_000],
    ["Gà viên", 55_000],
    ["Phô mai que", 45_000],
    ["Hạt điều", 45_000],
    ["Bắp rang", 30_000],
  ],
  [
    ["Cơm gà", 55_000],
    ["Cơm bò", 65_000],
    ["Mì Ý bò bằm", 65_000],
    ["Salad gà", 55_000],
  ],
];

export function fixtureMenuItems(): MenuItem[] {
  let id = 0;
  return productsByCategory.flatMap((rows, index) =>
    rows.map(([name, unitPrice, status = "AVAILABLE"]) => ({
      id: ++id,
      categoryId: index + 1,
      name,
      unitPrice,
      status,
    })),
  );
}

export const fixtureAreas: FixtureArea[] = [
  { id: 1, name: "Khu acoustic", kind: "ACOUSTIC", status: "ACTIVE" },
  { id: 2, name: "Khu thường", kind: "REGULAR", status: "ACTIVE" },
  { id: 3, name: "Khu ngoài trời", kind: "REGULAR", status: "ACTIVE" },
];

/** B01–B36: B01–B08 acoustic, B09–B28 regular, B29–B36 outdoor; B36 is out of service. */
export function fixtureTables(): FixtureTable[] {
  return Array.from({ length: 36 }, (_, index) => {
    const number = index + 1;
    return {
      id: number,
      code: `B${String(number).padStart(2, "0")}`,
      seats: number % 3 === 0 ? 6 : number % 2 === 0 ? 4 : 2,
      areaId: number <= 8 ? 1 : number <= 28 ? 2 : 3,
      status: number === 36 ? "INACTIVE" : "ACTIVE",
      occupancy: "VACANT",
    };
  });
}

/** Reads the D20 demo flag; any storage failure means the shift is open. */
export function readFixtureShiftOpen(
  getStorage: () => Pick<Storage, "getItem"> | undefined,
): boolean {
  try {
    return getStorage()?.getItem(fixtureShiftStorageKey) !== "closed";
  } catch {
    return true;
  }
}

/**
 * Demo orders around the current time, after "SAMPLE_pos": open table orders with pending lines
 * (one overdue, one with 18 lines, one with an event surcharge), a finished table order (the
 * "Đã làm" tab), a paid table order still being prepared (R16), a room order on the seeded in-use
 * rental and a takeaway order.
 */
export function seedPosOrders(pos: PosFixtureState) {
  const { room } = pos;
  const now = room.time();
  const ago = (minutes: number) =>
    new Date(now - minutes * 60_000).toISOString();
  const itemId = (name: string) =>
    pos.menuItems.find((item) => item.name === name)!.id;

  function order(
    fields: Pick<FixtureOrder, "serviceType"> & Partial<FixtureOrder>,
    minutesAgo: number,
  ) {
    const created: FixtureOrder = {
      id: room.takeOrderId(),
      rentalIds: [],
      status: "OPEN",
      itemsAmount: 0,
      pendingItems: 0,
      paidAmount: 0,
      tableId: null,
      serviceRentalId: null,
      createdAt: ago(minutesAgo),
      shiftId: pos.shift.current?.id ?? null,
      ...fields,
    };
    room.orders.push(created);
    pos.assignTableVisit(created);
    return created;
  }
  function line(
    target: FixtureOrder,
    name: string,
    quantity: number,
    minutesAgo: number,
    prepared = 0,
    notes: string | null = null,
  ) {
    pos.addLine(
      target,
      { menuItemId: itemId(name), quantity, notes },
      ago(minutesAgo),
    ).preparedQuantity = prepared;
  }

  const overdue = order({ serviceType: "DINE_IN", tableId: 1 }, 22);
  line(overdue, "Cà phê sữa", 2, 22, 1, "Ít đá");
  line(overdue, "Trà đào", 1, 22);
  line(overdue, "Croissant bơ", 1, 22, 1);
  pos.surcharges.push({
    id: pos.takeSurchargeId(),
    orderId: overdue.id,
    label: "Acoustic",
    unitPrice: 30_000,
    quantity: 2,
  });

  const recent = order({ serviceType: "DINE_IN", tableId: 4 }, 6);
  line(recent, "Bạc xỉu", 1, 6);
  line(recent, "Trà vải", 2, 6, 0, "Không đường");

  const large = order({ serviceType: "DINE_IN", tableId: 12 }, 9);
  const largeItems = [
    "Cà phê đen",
    "Latte",
    "Cappuccino",
    "Americano",
    "Trà chanh",
    "Trà tắc",
    "Trà dâu",
    "Trà xoài",
    "Trà sữa lài",
    "Nước ép cam",
    "Sinh tố bơ",
    "Soda chanh",
    "Tiramisu",
    "Cheesecake",
    "Khoai tây chiên",
    "Gà viên",
    "Bánh mì thịt",
    "Cơm gà",
  ];
  largeItems.forEach((name, index) =>
    line(large, name, 1, 9, index < 10 ? 1 : 0),
  );

  const finished = order({ serviceType: "DINE_IN", tableId: 15 }, 45);
  line(finished, "Cà phê muối", 2, 45, 2);
  line(finished, "Bánh flan", 1, 45, 1);

  const paid = order({ serviceType: "DINE_IN", tableId: 20 }, 3);
  line(paid, "Sinh tố xoài", 1, 3);
  line(paid, "Cà phê trứng", 1, 3);

  const inUse = room.rentals.find(
    (rental) => rentalStatus(rental) === "IN_USE" && rental.orderId === null,
  );
  if (inUse) {
    const roomOrder = order(
      { serviceType: "STUDY_ROOM", serviceRentalId: inUse.id },
      8,
    );
    inUse.orderId = roomOrder.id;
    line(roomOrder, "Trà sữa ô long", 2, 8);
    line(roomOrder, "Bánh mì ốp la", 1, 8, 1);
  }

  const takeaway = order({ serviceType: "TAKEAWAY" }, 2);
  line(takeaway, "Cà phê đen", 1, 2);
  line(takeaway, "Bánh mì thịt", 2, 2);

  for (const seeded of room.orders)
    if (seeded.serviceType) pos.syncOrderSummary(seeded);
  paid.status = "PAID";
  paid.paidAmount = paid.itemsAmount;
}
