/** Set al que pertenecen los números de UNITS. */
const SET = 19;

/**
 * Número de cada campeón en el creador de equipos. Cambian con cada set.
 * Riot no los publica: salen de códigos compartidos en webs públicas (consultadas el 27-12-2026).
 */
const UNITS = new Map(Object.entries({
  ahri: 1001, akalikda: 1004, akalitruedamage: 1002, alistar: 1005, alune: 1006, amumu: 1007, annie: 1008,
  aphelios: 1009, ashe: 1010, aurora: 1011, bard: 1012, baronnashor: 1013, braum: 1014, briar: 1015,
  camille: 1016, draven: 1018, drmundo: 1019, ekko: 1020, elise: 1021, evelynn: 1022, ezreal: 1023,
  galio: 1024, garen: 1025, gnar: 1026, gragas: 1027, graves: 1097, gwen: 1028, illaoi: 1029, janna: 1030,
  jax: 1031, jhin: 1032, jinx: 1033, kaisa: 1034, karthus: 1035, katarina: 1036, kayle: 1037, kayn: 1038,
  kennen: 1039, kobuko: 1040, ksante: 1041, leesin: 1103, leona: 1042, lillia: 1043, locke: 1044, lucian: 1045,
  lulu: 1046, lux: 1047, malzahar: 1048, mel: 1049, missfortune: 1050, mordekaiser: 1099, nasus: 1098,
  neeko: 1052, nidalee: 1053, nunu: 1054, olaf: 1095, pyke: 1056, qiyana: 1057, rakan: 1096, rell: 1058,
  renataglasc: 1059, renekton: 1060, samira: 1061, senna: 1062, seraphine: 1063, sett: 1064, shyvana: 1065,
  smeech: 1066, sona: 1068, swain: 1069, syndra: 1070, taliyah: 1071, taric: 1072, teemo: 1073, thresh: 1074,
  tibbers: 1075, tristana: 1076, twistedfate: 1077, varus: 1078, vayne: 1079, vi: 1080, viego: 1081,
  vladimir: 1082, wukong: 1083, xayah: 1084, yasuo: 1085, yone: 1086, yorick: 1087, yunara: 1088, yuumi: 1089,
  zac: 1090, zeri: 1091, ziggs: 1092, zoe: 1093,
}));

const SLOTS = 10;

/** "Kai'Sa" y "KaiSa" son la misma clave. */
function unitKey(name: string): string {
  return name.toLowerCase().replace(/[^a-z]/g, '');
}

/**
 * Código para pegar en el creador de equipos: "02", 10 huecos de 3 dígitos hexadecimales ("000" si está
 * vacío) y "TFTSet<n>". Devuelve null si es otro set o si no se conoce algún campeón.
 */
export function teamCode(champions: string[], set: number): string | null {
  const units = [...new Set(champions.map((name) => UNITS.get(unitKey(name))))];
  if (set !== SET || units.length === 0 || units.length > SLOTS || units.includes(undefined)) return null;
  const slots = Array.from({ length: SLOTS }, (_, i) => (units[i] ?? 0).toString(16).padStart(3, '0'));
  return `02${slots.join('')}TFTSet${SET}`;
}
