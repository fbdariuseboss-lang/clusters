'use strict';
/* car_paint.js: codul carpaint.js din aplicatia unui prieten, preluat cu acordul lui (neschimbat). */
/*
 * carpaint.js - r94 (owner 2026-12-18 "build it with the exact shader and ID7 table"): the car widget's paint 1:1 with the
 * head unit. Read on the car, never shipped: the iDrive 7 head unit's own paint table
 *   VEHICLE_CARPAINT_colorregistry.pbc  protobuf, per entry f1 { f1 { f2 name } f6 { f6 { f1..f4 float32 } } }:
 *                                       CARPAINT_BASE|SPEC|REFL_<suffix> -> vec4 (rgb + exponent; proto3 leaves 0.0 out)
 *   variantregistry_ext_car.pbvar       per entry f1 { f1 { f4 va_VEHICLE_COLOUR_<name> } f2 { f1 { f2 CARPAINT_BASE }
 *                                       f3 { f1 { f2 CARPAINT_BASE_<suffix> } } } }: the colour -> its suffix
 * (ariciu G20 2026-12-17: /mnt/dataro/data/hmi/bmw/id7/widget/, 597 vec4s, 192 colours). They are the u_DiffuseValues /
 * u_SpecularValues / u_ReflectionValues of BMW's fx_welcome car shader (carimage.js). The car's colour: the HU coding
 * image /dev/shm/rawcodingdata byte 0x68 (CAFD 3E52 block 0x3000 byte 60 VEHICLE_COLOUR, 0x2c header; car-proven on the
 * iDrive 8 M4 only) -> NAMES (the coding's value names; NOT yet checked on an iDrive 7 car: the log line says what it read).
 * A colour the HU table lacks, or no code: the HU's own default (CARPAINT_*_DEFAULT). Pure, Node 8.
 *   parseRegistry(buf) -> { <name>: [r, g, b, w] }; parseVariants(buf) -> { <colour name>: <suffix> }
 *   codeOf(coding) -> 0..254 | null; resolve(code, reg, vars) -> { code, name, suffix, base, spec, refl, why } | null
 */
const CODE_OFF = 0x68;

function varint(b, i) {
    let v = 0, m = 1;
    for (;;) {
        if (i >= b.length) return null;
        const c = b[i++];
        v += (c & 127) * m; m *= 128;
        if (c < 128) return [v, i];
        if (m > 2 ** 49) return null;
    }
}
// one message's fields -> [{ f, t, v }] (v: Buffer for wire 2, number else) | null when it is not a whole message
function fields(b) {
    const out = [];
    let i = 0;
    while (i < b.length) {
        const k = varint(b, i); if (!k) return null;
        i = k[1];
        const f = Math.floor(k[0] / 8), t = k[0] & 7;
        if (t === 0) { const v = varint(b, i); if (!v) return null; out.push({ f, t, v: v[0] }); i = v[1]; }
        else if (t === 5) { if (i + 4 > b.length) return null; out.push({ f, t, v: b.readFloatLE(i) }); i += 4; }
        else if (t === 1) { if (i + 8 > b.length) return null; out.push({ f, t, v: b.readDoubleLE(i) }); i += 8; }
        else if (t === 2) { const n = varint(b, i); if (!n || n[1] + n[0] > b.length) return null; out.push({ f, t, v: b.slice(n[1], n[1] + n[0]) }); i = n[1] + n[0]; }
        else return null;
    }
    return out;
}
// the first wire-2 field along a path of field numbers (each step a nested message) -> Buffer | null
function at(b, path) {
    let cur = b;
    for (const f of path) {
        const fs = cur && fields(cur), e = fs && fs.find((x) => x.f === f && x.t === 2);
        if (!e) return null;
        cur = e.v;
    }
    return cur;
}
const top = (b) => (fields(b) || []).filter((x) => x.f === 1 && x.t === 2).map((x) => x.v);

function parseRegistry(buf) {
    const out = {};
    for (const e of top(buf)) {
        const name = at(e, [1, 2]), vec = at(e, [6, 6]);
        if (!name) continue;
        const v = [0, 0, 0, 0];
        (vec && fields(vec) || []).forEach((x) => { if (x.t === 5 && x.f >= 1 && x.f <= 4) v[x.f - 1] = x.v; });
        out[name.toString('latin1')] = v;
    }
    return out;
}
function parseVariants(buf) {
    const out = {};
    for (const e of top(buf)) {
        const c = at(e, [1, 4]), prop = at(e, [2, 1, 2]), val = at(e, [2, 3, 1, 2]);
        if (!c || !prop || !val || prop.toString('latin1') !== 'CARPAINT_BASE') continue;
        const cs = c.toString('latin1'), vs = val.toString('latin1');
        if (/^va_VEHICLE_COLOUR_/.test(cs) && /^CARPAINT_BASE_/.test(vs)) out[cs.slice(18)] = vs.slice(14);
    }
    return out;
}
function codeOf(coding) {
    if (!coding || coding.length <= CODE_OFF) return null;
    const v = coding[CODE_OFF];
    return v === 0xff ? null : v;   // erased coding: none
}
function resolve(code, reg, vars) {
    if (!reg) return null;
    const name = code === null || code === undefined ? null : NAMES[String(code)] || null;
    const own = name && vars && vars[name];
    const suffix = own && reg[`CARPAINT_BASE_${own}`] ? own : 'DEFAULT';
    const why = own && suffix === own ? 'the head unit\'s own' : !name ? (code === null ? 'no colour code' : `code ${code} unknown`) : `${name} not in the head unit's table`;
    const get = (k) => reg[`CARPAINT_${k}_${suffix}`];
    if (!get('BASE') || !get('SPEC') || !get('REFL')) return null;
    return { code, name, suffix, base: get('BASE'), spec: get('SPEC'), refl: get('REFL'), why };
}
// VEHICLE_COLOUR value names (CAFD 3E52; paints.py's coding table, iDrive 8 M4-proven)
const NAMES = {"1":"alpin_white","2":"black_2","3":"carbonschwarz_metallic","4":"black_sapphire_metallic","5":"kaschmirsilber_metallic","6":"melbournerot_metallic","7":"glaciersilber_metallic","8":"imperialblau_brillianteffekt_metallic","9":"sophistograu_brillianteffekt_metallic","10":"mineralweiss_metallic","11":"mineralgrau_metallic","12":"singapur_grau_metallic","13":"estorilblau_2_metallic","14":"sparkling_brown_metallic","15":"jatoba_metallic","16":"moonlight_silver_metallic","17":"flamencorot_brillianteffekt_metallic","18":"sparkling_storm_brillianteffekt_metallic","19":"platinsilber_metallic","20":"atlantikgrau_metallic","21":"mediterranblau_metallic","22":"brands_hatch_grey_metallic","23":"sonic_speed_blue_metallic","24":"misano_blau_metallic","25":"snapper_rocks_blue_metallic","26":"marina_bay_blau_metallic","27":"terrabraun_metallic","28":"phytonicblau_metallic","29":"sonnenstein_metallic","30":"galvanic_gold_metallic","31":"sunset_orange_metallic","32":"vermontbronze_metallic","33":"royal_burgundy_red_brillianteffekt","34":"magellangrau_metallic","35":"arktikgrau_brillianteffekt","36":"donington_grau_metallic","37":"kastanienbronze_metallic","38":"atlaszeder_metallic","39":"jucarobeige_metallic","40":"bluestone_metallic","41":"portimao_blau_metallic","42":"san_francisco_rot_metallic","43":"blue_ridge_mountain_metallic","44":"dravitgrau_metallic","45":"frozen_grey_2_metallic","46":"barcelona_blau_metallic","47":"manhattan_metallic","48":"toronto_rot_metallic","49":"motegi_rot_metallic","50":"azuritschwarz_metallic","51":"citrinschwarz_metallic","52":"rubinschwarz_metallic","53":"mondstein_metallic","54":"alpinablau_2_metallic","55":"champagner_quarz_metallic","56":"alpinagruen_2_metallic","57":"tansanitblau_metallic","58":"pyritbraun_metallic","59":"almandinbraun_metallic","60":"rhodonitsilber_metallic","61":"frozen_brass_metallic","62":"oxidgrau_metallic","63":"ametrin_metallic","64":"aventurinrot_2_metallic","65":"karmesinrot","66":"atacamagelb","67":"long_beach_blue_metallic","68":"manhattengruen_metallic","69":"berningrau_bernsteineffekt_metallic","70":"seaside_blue_metallic","71":"piemont_rot_metallic","72":"sao_paulo_yellow","73":"storm_bay_metallic","74":"isle_of_man_green_metallic","75":"frozen_portimao_blue_metallic","76":"sanremo_green_metallic","77":"premiere_silver","78":"infinite_black","79":"sapphire_black","80":"tansanitblau_2_metallic","81":"olivin_2","82":"lyrical_copper","83":"black_kirsch","84":"magma_red","85":"twilight_purple_RR","86":"dark_indigo","87":"black_solid","88":"belladonna_purple","89":"imperial_jade","90":"riverside_blau_metallic","91":"frozen_orange_metallic","92":"almandinbraun_2_metallic","93":"azuritschwarz_2_metallic","94":"champagner_quarz_2_metallic","95":"citrinschwarz_2_metallic","96":"oxidgrau_2_metallic","97":"rhodonitsilber_2_metallic","98":"frozen_brilliant_white_metallic","99":"frozen_bluestone_metallic","100":"brooklyn_grau_metallic","101":"frozen_pure_grey","102":"skyscraper_grey","103":"sparkling_kupfergrau_metallic","104":"thundernight_metallic","105":"aventurinrot_3_metallic","106":"nardograu","107":"oxfordgruen_2","108":"peridotgruen","109":"pure_metal_silver","110":"rauchtopas","111":"rosso_corsa","112":"alvitgrau_metallic","113":"arctic_race_blue_metallic","114":"blue_lagoon_metallic","115":"brands_hatch_grey_frozen","116":"frozen_deep_green_metallic","117":"frozen_portimao_blue_2_metallic","118":"frozen_tanzanite_blue_metallic","119":"macao_blau","120":"frozen_pure_grey_2_metallic","121":"ametrin_2_metallic","122":"san_marino_blau","123":"urban_green","124":"velvetblau","125":"verde_ermes_perl","126":"violett_blau_2","127":"frozen_brooklyn_grey_metallic","128":"silbergrau","129":"aurora_diamant_gruen","130":"brillantweiss","131":"british_racing_green","132":"daytonaviolett","133":"frozen_arctic_grey","134":"frozen_black","135":"frozen_brilliant_white","136":"frozen_cashmere_silver","137":"frozen_dark_brown","138":"space_silver_metallic","139":"utah_orange_metallic","140":"cape_york_green_metallic","141":"frozen_deep_grey_metallic","142":"flowing_mineral_grey","143":"mint_green","144":"frozen_dark_grey","145":"frozen_dark_silver","146":"frozen_marina_bay_blau","147":"grigio_telesto","148":"hockenheim_silber","149":"imolarot_2","150":"kreide","151":"laguna_seca_blau","152":"lime_rock_grey","153":"malachitgruen","154":"m_zandvoort_blue","155":"dakar_yellow_2","156":"liquid_copper_metallic","157":"bohemian_red","158":"pyritbraun_2_metallic","159":"scala_red","160":"arctic_white","161":"frozen_bronze","162":"frozen_orange_2","163":"mexico_blau","164":"santorinblau","165":"orinoco","166":"midnight_sapphire_2","167":"wildberry","168":"twilight_purple","169":"tramonto_bordeaux","170":"graphite_2","171":"vapour_violet","172":"iced_black_diamond","173":"satin_silver","174":"chartreuse","175":"frozen_solid_white","176":"silver_2","177":"speedgelb","178":"javagruen_2","179":"zanzibar_2","180":"gunmetal_2","181":"bostongruen","182":"feuerorange_3","183":"goodwoodgruen","184":"modegrau","185":"grauschwarz","186":"riviera_blue","187":"frozen_isle_of_man_green","188":"frozen_carbon_black","189":"bright_red","192":"jubilee_silver","193":"atlantis","194":"rubinrot_2","195":"nachtblau","196":"maledivenblau_2","197":"avusblau","198":"stratusgrau","199":"petrol_mica","200":"jerezschwarz","201":"voodoo_blue","204":"frozen_pure_red_metallic","208":"anthracite","209":"le_mans_blau","210":"miamiblau","211":"nightgold_2_metallic","212":"dark_grey_metallic","213":"bmw_i_blue_metallic","214":"titan_bronze_metallic","215":"mineral_red","216":"macadamia_metallic","217":"salamanca_blue","220":"veneziaviolett_metallic","224":"darkest_tungsten","225":"brass_messing","226":"sepia_violet_metallic","227":"mora_metallic","228":"signal_green","229":"sepang_bronze_metallic","230":"enzian_blue","231":"black_blue","232":"indianapolis_red_metallic","233":"iguazu_blue","236":"verde_mantis","240":"black_diamond","241":"mineral_white_metallic_matt","242":"monteverde","243":"wittering_blue","244":"morganite","245":"tempest_grey","246":"petra_gold","247":"white_sands","248":"english_white","249":"dark_emerald","252":"malachite_green_dark_metallic"};
module.exports = { parseRegistry, parseVariants, codeOf, resolve, fields, NAMES, CODE_OFF };
