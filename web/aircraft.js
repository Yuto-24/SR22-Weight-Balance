"use strict";
// Miyazaki W&B 20260907-1646, リスト G3:I19. Unverified against signed records.
// Excel code, basic empty weight (lb), moment / 1000 (lb·in).
const aircraft = [
  { code: "71MA", empty: 2311, index: 320.794 },
  { code: "72MB", empty: 2318, index: 321.893 },
  { code: "73MC", empty: 2311, index: 321.115 },
  { code: "74MD", empty: 2317, index: 322.184 },
  { code: "75ME", empty: 2312, index: 321.252 },
  { code: "76MF", empty: 2323, index: 323.008 },
  { code: "77MG", empty: 2317, index: 321.681 },
  { code: "78MH", empty: 2322, index: 322.96 },
  { code: "79MK", empty: 2324, index: 322.95 },
  { code: "81ML", empty: 2322, index: 322.522 },
  { code: "82MN", empty: 2312, index: 321 },
  { code: "83MP", empty: 2315, index: 321.554 },
  { code: "84MQ", empty: 2321, index: 322.434 },
  { code: "85MR", empty: 2316, index: 321.988 },
  { code: "86MV", empty: 2305, index: 319.978 },
  { code: "87MW", empty: 2356, index: 328.438 },
  { code: "24HL", empty: 2322, index: 322.262 },
];
if (typeof module !== "undefined") module.exports = aircraft;
