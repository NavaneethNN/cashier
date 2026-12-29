import "server-only";
import ExcelJS from "exceljs";
import { formatDate } from "@kg/core/dates";
import { BORDER, FONT, titleBlock } from "@/lib/excel";
import type { QrDayReport } from "@kg/qr/report";

/** The day's QR sales as a workbook: a summary sheet, then items and stock products. */
export async function buildQrSalesWorkbook(r: QrDayReport): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "KG Cinemas";
  const rupees = (paise: number) => paise / 100;
  const money = '"₹"#,##0.00';

  const table = (ws: ExcelJS.Worksheet, heading: string, header: string[], rows: (string | number)[][], moneyCols: number[] = []) => {
    const h = ws.addRow([heading]);
    h.font = { name: FONT, bold: true, size: 12 };
    const hr = ws.addRow(header);
    hr.eachCell((c) => {
      c.font = { name: FONT, bold: true };
      c.border = BORDER;
    });
    for (const values of rows) {
      const row = ws.addRow(values);
      row.eachCell((c, col) => {
        c.font = { name: FONT };
        c.border = BORDER;
        if (moneyCols.includes(col)) c.numFmt = money;
      });
    }
    if (rows.length === 0) ws.addRow(["None"]).font = { name: FONT, italic: true };
    ws.addRow([]);
  };

  const summary = wb.addWorksheet("Summary");
  summary.columns = [{ width: 28 }, { width: 14 }, { width: 16 }, { width: 14 }];
  titleBlock(summary, ["QR sales", formatDate(r.businessDate)], 4);
  table(
    summary,
    "Totals",
    ["", "Amount"],
    [
      ["Orders", r.orders],
      ["Sales", rupees(r.salesPaise)],
      ...(r.discountPaise ? [["Spend target money off (sales are after it)", rupees(r.discountPaise)]] : []),
      ...(r.unpaidPaise ? [["Never paid", rupees(r.unpaidPaise)]] : []),
      ["Cancelled orders", r.cancelled],
      ["Cash given back", rupees(r.refunds.givenPaise)],
      ["Cash still to give back", rupees(r.refunds.paise - r.refunds.givenPaise)],
    ],
  );
  summary.eachRow((row) => {
    if (["Sales", "Never paid", "Cash given back", "Cash still to give back"].includes(String(row.getCell(1).value))) row.getCell(2).numFmt = money;
  });
  table(
    summary,
    "Payment",
    ["How", "Orders", "Amount"],
    r.payments.map((c) => [c.label, c.orders, rupees(c.paise)]),
    [3],
  );
  table(
    summary,
    "Screens",
    ["Screen", "Orders", "Amount"],
    r.screens.map((c) => [c.label, c.orders, rupees(c.paise)]),
    [3],
  );
  table(
    summary,
    "Delivery",
    ["How guests got it", "Orders", "Amount"],
    r.deliveries.map((c) => [c.label, c.orders, rupees(c.paise)]),
    [3],
  );

  const items = wb.addWorksheet("Items");
  items.columns = [{ width: 32 }, { width: 10 }, { width: 14 }];
  titleBlock(items, ["QR items sold", formatDate(r.businessDate)], 3);
  table(
    items,
    "Menu items",
    ["Item", "Qty", "Amount"],
    r.items.map((i) => [i.name, i.quantity, rupees(i.paise)]),
    [3],
  );

  const prods = wb.addWorksheet("Stock products");
  prods.columns = [{ width: 36 }, { width: 12 }, { width: 12 }];
  titleBlock(prods, ["Stock products used by QR orders", formatDate(r.businessDate)], 3);
  table(
    prods,
    "Products",
    ["Product", "Quantity", "Unit"],
    r.products.map((p) => [p.name, p.quantity, p.unit]),
  );
  if (r.unlinked.length)
    table(
      prods,
      "Items with no product linked",
      ["Item"],
      r.unlinked.map((n) => [n]),
    );

  return Buffer.from(await wb.xlsx.writeBuffer());
}
