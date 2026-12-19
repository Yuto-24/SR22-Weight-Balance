"use strict";

// Airport tables and distance calculations are independent of form and chart state.
const RunwayPerformance = (() => {
const airports='RJFM RJFK RJFU RJFS RJFT RJFG RJFO RJFC RJFE RJOM RJOK RJOT RJOB RJOA'.split(' ');

// 宮崎版「リスト」G22:N35, keyed by RWY. Each pair is T/O, L/D (%).
const slopes={"RJFM":{"27":[0.08,-0.087],"09":[0.11,0.11]},
 "RJFK":{"16":[-0.21,-0.21],"34":[0.715,0.715]},
 "RJFU":{"14":[-0.115,-0.115],"32":[-0.12,-0.12]},
 "RJFS":{"11":[0,0],"29":[0,0]},
 "RJFT":{"25":[-0.213,-0.213],"07":[0.61,0.61]},
 "RJFG":{"13":[-0.3,-0.3],"31":[0.3,0.3]},
 "RJFO":{"19":[-0.076,-0.076],"01":[0,0]},
 "RJFC":{"14":[0.529,0.529],"32":[-0.3,-0.3]},
 "RJFE":{"21":[-0.528,-0.528],"03":[0.803,0.803]},
 "RJOM":{"14":[-0.363,-0.363],"32":[-0.087,-0.087]},
 "RJOK":{"14":[-0.1,-0.176],"32":[0.34,0.34]},
 "RJOT":{"26":[0.482,0.482],"08":[0.64,0.64]},
 "RJOB":{"25":[-0.6,-0.6],"07":[-0.6,-0.6]},
 "RJOA":{"10":[0.3,0.3],"28":[0.5,0.5]}};
// INPUT E14 / G16 use DATA O70:AC70. Source rows DATA N71:AC84.
const intersections={"RJFM":["通常","N1","N2","N3","N4","S1","S2","S3","S4","S5","S6","S7"],
 "RJFK":["通常","T1","T2","T3","T4","T5","T6","T7","T8"],
 "RJFU":["通常","T1","T2","T3","T4","T5","T6"],
 "RJFS":["通常","11End","11通常","T1","T2","29通常","29End"],
 "RJFT":["通常","T1","T2","T3","T4","T5","T6","T7","T8"],
 "RJFG":["通常","31End","31通常","Apron","13通常","13End"],
 "RJFO":["通常","T0","T1","T2","T3","T4","T5","T6"],
 "RJFE":["通常","03End","03通常","S-Apron","N-Apron","21End"],
 "RJFC":["通常","03End","03通常","Apron","21通常","21End"],
 "RJOM":["通常","T1","T2","T3","T4","T5","T6","T7","T8"],
 "RJOK":["通常","T1","T2","T3","T4","T5","T6"],
 "RJOT":["通常","T1","T2","T3","T4","T5"],
 "RJOB":["通常","T1","T2","T3","T4","T5","T6","T7"],
 "RJOA":["通常","T1","T2","T3","T4","T5","T6"]};
const directions=code=>Object.keys(slopes[code]||{}).sort();

// Workbook airport sheets D71, C72 and F72, ordered from left to right
// in the embedded PNG. Image anchors are approximate percentages.
const strips={
 RJFM:['09','27',8250,13.3,89.2,25.7],RJFK:['16','34',9900,9.4,91.1,19.6],
 RJFU:['14','32',9900,8.9,95.4,30],RJFS:['11','29',6600,26,92,34.7],
 RJFT:['07','25',9900,8.8,93.5,54],RJFO:['19','01',9900,6.3,91,26.7],
 RJFG:['13','31',6600,5,95.1,33.4],RJFC:['14','32',4950,5,94.9,27.7],
 RJFE:['03','21',6600,31,94,27],RJOM:['14','32',8250,8.6,93,34],
 RJOK:['14','32',8250,3.3,97.1,39],RJOT:['08','26',8250,8,90.9,31.4],
 RJOB:['07','25',9900,3.6,97.4,36.5],RJOA:['10','28',9900,3.4,87.6,24.3]
};
// Airport sheets C72, C75, J75:K90. Positions are measured from RWY 1.
const taxiways={"RJFM":{"first":"27","landing":330,"usual":[["N4","N1"],["N4","N1"]],"points":{"N1":7800,"N2":5900,"N3":4960,"N4":3500,"S1":8200,"S2":7920,"S3":6310,"S4":4960,"S5":3340,"S6":1850,"S7":0}},
 "RJFK":{"first":"34","landing":330,"usual":[["T2","T6"],["T4","T1"]],"points":{"T1":0,"T2":1600,"T3":3700,"T4":5800,"T5":7000,"T6":7800,"T7":9600,"T8":9800}},
 "RJFU":{"first":"32","landing":330,"usual":[["T2","T5"],["T2","T5"]],"points":{"T1":0,"T2":1360,"T3":4140,"T4":6210,"T5":8215,"T6":9870}},
 "RJFS":{"first":"29","landing":0,"usual":[["11通常","29通常"],["11通常","29通常"]],"points":{"11End":50,"11通常":213,"T1":3300,"T2":2150,"29通常":6387,"29End":6600}},
 "RJFT":{"first":"07","landing":330,"usual":[["T2","T6"],["T2","T6"]],"points":{"T1":50,"T2":1700,"T3":3330,"T4":4970,"T5":6575,"T6":8210,"T7":9830}},
 "RJFO":{"first":"01","landing":330,"usual":[["T1","T5"],["T1","T5"]],"points":{"T0":50,"T1":1700,"T2":3330,"T3":4975,"T4":6605,"T5":8200,"T6":9820}},
 "RJFG":{"first":"31","landing":0,"usual":[["31通常","13通常"],["31通常","13通常"]],"points":{"31End":50,"31通常":213,"Apron":4120,"13通常":6387,"13End":6600}},
 "RJFC":{"first":"14","landing":0,"usual":[["03通常","21通常"],["03通常","21通常"]],"points":{"03End":30,"03通常":213,"Apron":2980,"21通常":4737,"21End":4950}},
 "RJFE":{"first":"03","landing":0,"usual":[["03通常","21通常"],["03通常","21通常"]],"points":{"03End":30,"03通常":213,"S-Apron":4600,"N-Apron":5190,"21通常":6387,"21End":6600}},
 "RJOM":{"first":"14","landing":330,"usual":[["T2","T6"],["T2","T6"]],"points":{"T1":70,"T2":1500,"T3":2550,"T4":4050,"T5":5070,"T6":6580,"T7":7490,"T8":8050}},
 "RJOK":{"first":"32","landing":330,"usual":[["T2","T5"],["T2","T5"]],"points":{"T1":40,"T2":1630,"T3":3250,"T4":4925,"T5":6600,"T6":8220}},
 "RJOA":{"first":"10","landing":330,"usual":[["T5","T2"],["T5","T2"]],"points":{"T1":9850,"T2":7950,"T3":5950,"T4":3980,"T5":1850,"T6":40}},
 "RJOT":{"first":"26","landing":330,"usual":[["T2","T4"],["T2","T4"]],"points":{"T1":50,"T2":1680,"T3":4140,"T4":6620,"T5":8200}},
 "RJOB":{"first":"07","landing":330,"usual":[["T2","T6"],["T2","T6"]],"points":{"T1":30,"T2":1650,"T3":3330,"T4":5010,"T5":6630,"T6":8270,"T7":9870}}};


// D71 uses the workbook's common scale of 3.3 units/m. Compare before rounding.
const minimumRunwayM=1200;
const workbookUnitsPerM=3.3;
function twyStart(rwy,choice,reverse,code){
 const airport=taxiways[code];
 if(!airport||!directions(code).includes(rwy))return null;
 const len=strips[code][2],first=rwy===airport.first;
 const label=choice==='通常'?airport.usual[Number(reverse)][first?0:1]:choice;
 // RJFC's 03/21 positions cannot be mapped to its 14/32 runway.
 if(!Object.hasOwn(airport.points,label)||(/^\d\d/.test(label)&&!directions(code).includes(label.slice(0,2))))return null;
 const value=airport.points[label];
 if(!Number.isFinite(value)||value<0||value>len)return null;
 const start=first?value:len-value;
 const remaining=len-start;
 if(remaining<minimumRunwayM*workbookUnitsPerM)return null;
 return {label,start,remainingM:remaining/workbookUnitsPerM};
}
// DATA!D5:L54. Five altitude rows per block; OAT columns 0..40 by 5.
// Blocks: T/O GND 2900/3600, TTL 2900/3600, L/D GND 100/50/0, TTL 100/50/0.
const tables=[
 [610,635,659,685,710,737,763,791,818],
 [642,668,693,720,747,775,802,831,860],
 [673,700,727,755,783,812,841,872,902],
 [708,737,765,795,824,855,885,917,949],
 [743,773,802,833,864,897,929,962,995],
 [965,1004,1042,1083,1123,1165,1207,1251,1294],
 [1014,1055,1095,1138,1180,1225,1269,1315,1360],
 [1063,1106,1148,1193,1237,1284,1330,1378,1426],
 [1118,1163,1208,1255,1301,1350,1399,1450,1500],
 [1172,1220,1267,1316,1365,1416,1467,1520,1573],
 [971,1007,1043,1081,1118,1157,1195,1235,1275],
 [1019,1057,1095,1134,1173,1214,1254,1296,1338],
 [1066,1106,1146,1187,1228,1271,1313,1357,1401],
 [1120,1162,1203,1247,1290,1335,1379,1425,1471],
 [1173,1217,1260,1306,1351,1398,1444,1493,1541],
 [1680,1742,1804,1869,1933,2000,2066,2135,2203],
 [1762,1827,1892,1960,2027,2097,2167,2239,2311],
 [1844,1912,1980,2051,2121,2194,2267,2343,2418],
 [1935,2006,2077,2151,2225,2302,2379,2458,2537],
 [2025,2100,2174,2252,2329,2410,2490,2573,2656],
 [1117,1138,1158,1178,1198,1219,1239,1260,1280],
 [1137,1158,1179,1200,1220,1241,1262,1283,1303],
 [1158,1179,1200,1222,1243,1264,1285,1306,1327],
 [1179,1201,1222,1244,1266,1288,1309,1331,1352],
 [1201,1223,1245,1267,1289,1311,1333,1355,1377],
 [1166,1188,1209,1230,1251,1273,1294,1316,1337],
 [1187,1209,1231,1253,1274,1296,1318,1340,1361],
 [1209,1231,1253,1276,1298,1320,1342,1364,1386],
 [1231,1254,1276,1299,1322,1345,1367,1390,1412],
 [1254,1277,1300,1323,1346,1369,1392,1415,1438],
 [1365,1390,1415,1440,1465,1490,1515,1540,1565],
 [1390,1416,1441,1467,1492,1518,1543,1569,1594],
 [1415,1441,1467,1493,1519,1545,1571,1597,1623],
 [1441,1468,1494,1521,1547,1574,1600,1627,1653],
 [1468,1495,1522,1549,1576,1603,1629,1656,1683],
 [2447,2476,2505,2535,2565,2595,2625,2655,2685],
 [2476,2506,2536,2567,2597,2628,2659,2690,2721],
 [2506,2537,2567,2599,2630,2662,2693,2725,2757],
 [2537,2569,2600,2632,2664,2697,2729,2762,2794],
 [2568,2601,2633,2666,2699,2732,2765,2799,2832],
 [2681,2713,2745,2778,2810,2843,2875,2909,2942],
 [2713,2746,2779,2812,2845,2879,2912,2947,2981],
 [2745,2779,2813,2847,2881,2916,2950,2985,3020],
 [2779,2814,2849,2884,2919,2954,2989,3025,3061],
 [2814,2850,2885,2921,2957,2993,3029,3066,3103],
 [3165,3203,3241,3280,3319,3359,3398,3438,3478],
 [3203,3243,3282,3322,3361,3402,3442,3483,3524],
 [3242,3283,3323,3364,3404,3446,3487,3529,3571],
 [3283,3325,3366,3408,3449,3492,3534,3577,3620],
 [3324,3367,3409,3452,3495,3539,3582,3626,3670]
];
const elevations={"RJFM":19,"RJFK":891,"RJFU":8,"RJFS":6,"RJFT":632,"RJFG":768,"RJFO":17,"RJFC":122,"RJFE":251,"RJOM":13,"RJOK":29,"RJOT":607,"RJOB":117,"RJOA":1086};
function pressureAltitude(code,qnh){
 const raw=String(qnh??'').trim();
 if(!Object.hasOwn(elevations,code)||!/^\d{4}$/.test(raw)||Number(raw)===0)return null;
 return elevations[code]+(2992-Number(raw))*10;
}

function performanceDistances(c,landing,reverse,grade,takeoffSignGrade=grade){
 const {pa,temp,wind,weight,arrival}=c;
 const rwy=reverse?((Number(c.rwy)+17)%36)+1:Number(c.rwy);
 const missing=reason=>({ground:null,air:null,total:null,reason});
 if(!directions(c.code).includes(c.rwy))return missing('INPUT で使用 RWY を選択してください。');
 if(pa===null)return missing('QNH を確認してください。');
 if(!/^-?\d+(\.\d+)?$/.test(String(temp??'').trim()))return missing('気温を確認してください。');
 if(!/^\d{5}$/.test(wind)||Number(wind.slice(0,3))>360)return missing('風を確認してください。');
 const altitude=Math.ceil(pa/500),column=Math.max(0,Math.ceil(Number(temp)/5));
 if(altitude<0||altitude>4||column>8)return missing('気圧高度または気温が距離表の範囲外です。');
 if(!Number.isFinite(weight))return missing('第'+c.source+'レグの W&B を確認してください。');
 const speed=Number(wind.slice(-2)),angle=(Number(wind.slice(0,3))-rwy*10)*Math.PI/180;
 const head=Math.floor(Math.cos(angle)*speed);
 let block,windStep,slopePercent,ac=0;
 if(landing){
  const flap=arrival?['100%','50%','0%'].indexOf(c.flaps):0;
  if(flap<0)return missing('Flaps を選択してください。');
  if(arrival&&head>=36)return missing('風成分が距離表の範囲外です。');
  block=4+flap;
  windStep=head>0?130:20;
  slopePercent=grade>0?-9:-27;
 }else{
  if(!['ON','OFF'].includes(c.ac))return missing('Air conditioner を選択してください。');
  block=weight>2900?1:0;
  windStep=head>0?120:20;
  slopePercent=takeoffSignGrade>0?22:7;
  ac=c.ac==='ON'?1:0;
 }
 // Use integer ratios so an exact number of feet never gains a foot from
 // floating point multiplication. Takeoff tailwind correction is capped at 50%.
 const effectiveHead=landing?head:Math.max(-10,head);
 const lookup=b=>Math.ceil(tables[b*5+altitude][column]*(windStep-effectiveHead)/windStep);
 const roll=lookup(block),ttl=lookup(block+(landing?3:2));
 // Grades are percentages with up to six decimals. AIR is the difference
 // of the two wind-adjusted distances, so TTL always equals GND + AIR.
 const scale=100*1e6;
 const adjustedRoll=roll*(scale+Math.round(grade*1e6)*slopePercent)/scale+100*ac;
 const air=ttl-roll+50*ac;
 if(adjustedRoll<0||air<0)return missing('性能表の条件を確認してください。');
 const ground=Math.ceil(adjustedRoll);
 return {ground,air,total:ground+air};
}

return { airports, slopes, intersections, directions, strips, taxiways, twyStart, pressureAltitude, performanceDistances };
})();
if (typeof module !== "undefined") module.exports = RunwayPerformance;
