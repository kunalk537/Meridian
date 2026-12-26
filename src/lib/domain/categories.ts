/**
 * What Meridian knows about parts, as data: every comparable spec (its unit,
 * the names suppliers and engineers use for it) and every part family (how
 * people ask for it, which catalogue sections hold it, what a bare "30A" means).
 */

export type SpecKey = string;
export type SpecOp = "covers" | "min" | "max" | "eq";

export interface SpecDef {
  label: string;
  unit: string;
  /** What a value without a comparison word means: "100V MOSFET" is at least 100 V. */
  op: SpecOp;
  /** Supplier attribute names. */
  attr?: RegExp;
  /** Words people use for it in a request (regex source, no anchors). */
  alias?: string;
  /** ± values: compare by magnitude. */
  sym?: boolean;
}

const s = (label: string, unit: string, op: SpecOp, attr?: RegExp, alias?: string, sym?: boolean): SpecDef => ({ label, unit, op, attr, alias, sym });

/** Order matters: for each attribute name the first spec that matches wins. */
export const SPECS: Record<SpecKey, SpecDef> = {
  vds: s("Vds", "V", "min", /^(drain to source voltage|drain.source.*volt|vds)/i, "vdss?|drain[- ]source voltage"),
  id: s("Id", "A", "min", /^(continuous drain|current - continuous drain)/i, "i[_ ]?d|drain current"),
  rdson: s("Rds(on)", "Ω", "max", /^(drain[- ]source on|rds ?\(?on|ron$|on-state resistance)/i, "r?ds?[- ]?\\(?on\\)?|on[- ]?resistance|on[- ]state resistance"),
  vgsth: s("Vgs(th)", "V", "max", /^(gate threshold|vgs\(th\))/i, "vgs\\(?th\\)?|gate threshold(?: voltage)?|threshold"),
  qg: s("Qg", "C", "max", /^(total )?gate charge/i, "qg|gate charge"),
  ciss: s("Ciss", "F", "max", /^input capacitance/i, "ciss|input capacitance"),
  vgsmax: s("Vgs max", "V", "min", /^vgs$/i, "vgs(?: ?max)?"),
  vceo: s("Vceo", "V", "min", /^collector.?-? ?emitter (voltage|breakdown)|^collector - emitter/i, "vceo?|collector[- ]emitter voltage"),
  ic: s("Ic", "A", "min", /^(current - collector\(ic|collector current)/i, "ic|collector current"),
  hfe: s("hFE", "", "min", /^dc current gain/i, "hfe|current gain|beta"),
  vcesat: s("Vce(sat)", "V", "max", /^vce ?saturation/i, "vce\\(?sat\\)?"),
  ft: s("fT", "Hz", "min", /^transition frequency/i, "f_?t|transition frequency"),
  vz: s("Vz", "V", "eq", /^zener voltage/i, "vz|zener voltage"),
  vcoil: s("Coil", "V", "eq", /^coil voltage/i, "coil(?: voltage)?"),
  iswitch: s("Contact", "A", "min", /^(switching current|contact rating|maximum switching)/i, "contacts?(?: rating| current)?|switching current"),
  dropout: s("Dropout", "V", "max", /^(voltage dropout|dropout)/i, "drop[- ]?out(?: voltage)?|vdo"),
  psrr: s("PSRR", "dB", "min", /^power supply rejection/i, "psrr"),
  fsw: s("Fsw", "Hz", "min", /^(frequency - switching|switching frequency)/i, "fsw|switching freq(?:uency)?"),
  vcm: s("Vcm", "V", "covers", /^(vcm|common.mode voltage)/i, "vcm|common[- ]mode(?: voltage)?"),
  gain: s("Gain", "", "eq", /^gain$/i, "gain"),
  gbw: s("GBW", "Hz", "min", /^(gain bandwidth|bandwidth|-3db)/i, "gbw|gbp|gain[- ]bandwidth(?: product)?|bandwidth|bw"),
  slew: s("Slew", "V/s", "min", /^slew rate/i, "slew(?: rate)?"),
  noise: s("Noise", "V/√Hz", "max", /noise density/i, "noise(?: density)?|en"),
  vnoise: s("Noise", "V", "max", /^noise/i, "noise|output noise"),
  vos: s("Vos", "V", "max", /^(vos|input offset voltage$|offset voltage)/i, "vos|offset(?: voltage)?"),
  ib: s("Ib", "A", "max", /^(ib\b|input bias)/i, "ib|bias current|input bias(?: current)?"),
  ioffb: s("Load current", "A", "min", /^maximum continuous current/i, "load current|continuous current"),
  gpk: s("Peak drive", "A", "min", /^(current - output low|peak output|output peak)/i, "peak(?: drive| gate)?(?: current)?|sink(?: current)?"),
  vout: s("Vout", "V", "eq", /^(output voltage|voltage - output)/i, "vout|output(?: voltage)?"),
  iout: s("Iout", "A", "min", /^(output current|maximum continuous|current - output)/i, "iout|output current|load current"),
  pout: s("Pout", "W", "min", /^output power/i, "output power|pout"),
  resistance: s("R", "Ω", "eq", /^resistance( @|$)/i, "resistance"),
  zfreq: s("Z", "Ω", "eq", /^impedance/i, "impedance|z"),
  tolerance: s("Tol", "%", "max", /^(tolerance|resistance tolerance)$/i, "tol(?:erance)?|accuracy", true),
  tcr: s("Tempco", "ppm", "max", /^temperature coefficient$/i, "tempco|tcr|temp(?:erature)? coefficient|drift", true),
  capacitance: s("C", "F", "eq", /^capacitance$/i, "capacitance"),
  esr: s("ESR", "Ω", "max", /^(equivalent series|esr)/i, "esr"),
  ripple: s("Ripple", "A", "min", /^ripple current/i, "ripple(?: current)?"),
  life: s("Life", "s", "min", /^lifetime/i, "life(?:time)?"),
  inductance: s("L", "H", "eq", /^inductance/i, "inductance"),
  isat: s("Isat", "A", "min", /^saturation current/i, "isat|saturation(?: current)?"),
  dcr: s("DCR", "Ω", "max", /^(dc resistance|dcr)/i, "dcr|dc resistance"),
  ihold: s("I hold", "A", "eq", /^hold current/i, "hold(?: current)?|ihold"),
  itrip: s("I trip", "A", "max", /^trip current/i, "trip(?: current)?"),
  vf: s("Vf", "V", "max", /^(forward voltage|voltage - forward)/i, "vf|forward(?: voltage)?(?: drop)?"),
  trr: s("trr", "s", "max", /^reverse recovery/i, "trr|reverse recovery(?: time)?|recovery time"),
  ileak: s("Leakage", "A", "max", /^reverse leakage/i, "leakage(?: current)?|ir"),
  standoff: s("Standoff", "V", "eq", /^(reverse stand-?off|voltage - reverse standoff)/i, "stand-?off(?: voltage)?|vrwm"),
  clamp: s("Clamp", "V", "max", /^clamping voltage/i, "clamp(?:ing)?(?: voltage)?|vc"),
  ppp: s("Pulse power", "W", "min", /^peak pulse power/i, "pulse power|peak(?: pulse)? power|ppp"),
  ipp: s("Ipp", "A", "min", /^peak (pulse )?current/i, "ipp|pulse current"),
  cj: s("Cj", "F", "max", /^junction capacitance/i, "cj|junction capacitance|capacitance"),
  itrig: s("Igt", "A", "max", /^current - gate trigger/i, "igt|gate trigger"),
  vrating: s("V rating", "V", "min", /^(rated voltage|reverse voltage|voltage rat|voltage - rated|voltage - dc reverse|peak off|supply voltage \(max|overload voltage|load voltage|varistor voltage|dc voltage)/i, "vr(?:rm)?|vdc|rated voltage|voltage rating|reverse voltage|working voltage"),
  irating: s("I rating", "A", "min", /^(rated current|rectified|current - rectified|power current rating|current rating|contact current|signal current|current - on state|forward current|charge current)/i, "rated current|current rating|irms|if"),
  vtrip: s("Threshold", "V", "eq", /^(threshold voltage|voltage - threshold)/i, "threshold|trip|reset voltage"),
  freq: s("Freq", "Hz", "eq", /^frequency/i, "freq(?:uency)?"),
  load: s("C load", "F", "eq", /^load capacitance/i, "load(?: cap(?:acitance)?)?|cl"),
  stability: s("Stability", "ppm", "max", /^frequency (stability|tolerance)/i, "stability", true),
  flash: s("Flash", "B", "min", /^(program storage|program memory size|flash)/i, "flash|rom|program memory"),
  ram: s("RAM", "B", "min", /^(ram size|ram$|sram)/i, "s?ram"),
  clock: s("Clock", "Hz", "min", /^(cpu maximum|clock frequency|speed)/i, "clock|cpu|speed|core speed"),
  gpio: s("GPIO", "", "min", /^number of i\/o/i, "gpios?|i\\/?os?"),
  bits: s("Bits", "", "eq", /^(resolution|core size)/i, "bits?|resolution"),
  sps: s("Sample rate", "Hz", "min", /^(sampling rate|update rate)/i, "sample rate|sampling(?: rate)?"),
  memory: s("Size", "B", "eq", /^memory size/i, "memory|density|size|storage"),
  datarate: s("Data rate", "bps", "min", /^data rate/i, "data ?rate|speed|baud"),
  viso: s("Isolation", "V", "min", /^isolation voltage/i, "isolation(?: voltage)?|viso"),
  ctr: s("CTR", "%", "min", /^current transfer ratio.*min/i, "ctr"),
  tpd: s("Delay", "s", "max", /^(propagation delay|response time)/i, "tpd|prop(?:agation)?[- ]delay|delay|response(?: time)?"),
  accuracy: s("Accuracy", "℃", "max", /^(tolerance|accuracy)/i, "accuracy|accurate", true),
  cells: s("Cells", "", "eq", /^number of cells/i, "cells?"),
  channels: s("Channels", "", "eq", /^(number of (channels|outputs|drivers|circuits|gates|elements|voltages)|speaker channels|number of resistors)/i, "ch(?:annels?)?"),
  pins: s("Pins", "", "eq", /^(number of (contacts|positions|pins)$|number of positions or pins|number of pins per row)/i, "pins?|positions?|pos|contacts?|ways?|p"),
  rows: s("Rows", "", "eq", /^number of rows/i, "rows?"),
  pitch: s("Pitch", "m", "eq", /^(pitch|lead pitch|pin spacing|hole\/pin)/i, "pitch|spacing"),
  wavelength: s("Wavelength", "m", "eq", /^(wavelength|peak wavelength)/i, "wavelength"),
  mcd: s("Brightness", "cd", "min", /^luminous intensity/i, "brightness|intensity"),
  angle: s("Angle", "°", "min", /^viewing angle/i, "(?:viewing |beam )?angle"),
  power: s("Power", "W", "min", /^(power dissipation|pd - power|power$|power\(|rated wattage|coil rated power)/i, "power(?: rating)?|pd|wattage"),
  iq: s("Iq", "A", "max", /^(quiescent|supply current|standby|current - supply|current consumption)/i, "iq|quiescent(?: current)?|supply current|standby(?: current)?"),
  supply: s("Supply", "V", "covers", /^(supply voltage|single supply|voltage - supply|operating voltage|voltage - input|input voltage|motor drive voltage|maximum power supply)/i, "supply(?: voltage)?|vcc|vdd|powered from"),
  vin: s("Vin", "V", "covers", undefined, "vin|input(?: voltage)?|supply(?: voltage)?"),
  temp: s("Temp", "℃", "covers", /^operating (junction )?temperature/i, "temp(?:erature)?(?: range)?"),
};

export const SPEC_LABEL: Record<SpecKey, string> = Object.fromEntries(Object.entries(SPECS).map(([k, d]) => [k, d.label]));

export type CategoryId = string;

export interface Category {
  id: CategoryId;
  label: string;
  match: RegExp;
  /** Catalogue sections that hold these parts. */
  sub: RegExp;
  /** Distributor search phrases, best first. */
  phrases: string[];
  columns: SpecKey[];
  /** What a bare quantity means here, by unit. */
  bind: Record<string, SpecKey>;
  /** Specs worth optimising when nobody says otherwise: [key, better direction]. */
  merit?: [SpecKey, "low" | "high"];
  /** Text the part must carry; narrows a section shared by several families. */
  need?: [string, string, string];
  /** JLCSearch parametric endpoint, for use while the catalogue is missing. */
  endpoint?: string;
  accept?: RegExp;
}

const c = (id: string, label: string, match: RegExp, sub: RegExp, phrases: string, columns: string, bind: string, more: Partial<Category> = {}): Category => ({
  id, label, match, sub, phrases: phrases.split("|"), columns: columns.split(" ").filter(Boolean),
  bind: Object.fromEntries(bind.split(" ").filter(Boolean).map((b) => b.split("="))), ...more,
});

/** Order matters: the first match wins, so specific names precede generic ones. */
export const CATEGORIES: Category[] = [
  // Amplifiers, sensing
  c("csa", "Current-sense amplifier", /current[- ]?sens\w*(?!.*(resistor|transformer|hall))|shunt (amp|monitor)|\bcsa\b/i, /^current sense amplifiers$/i, "current sense amplifier", "vcm gain supply gbw vos", "V=vcm Hz=gbw", { accept: /current.?sense/i }),
  c("shunt", "Current-sense resistor", /shunt|current[- ]?sens\w* resistor|\b\d+(\.\d+)?\s*m\s*(ω|ohms?)\b.*resistor/i, /^(current sense \/ shunt|chip resistor)/i, "current sense resistor", "resistance tolerance power tcr", "Ω=resistance W=power %=tolerance ppm=tcr", { accept: /resistor/i }),
  c("optotriac", "Triac / SCR optocoupler", /opto.?triac|triac.*(opto|driver)|(opto|isolat).*triac/i, /^triac, scr output/i, "optotriac", "viso itrig vrating", "V=vrating A=itrig"),
  c("ssr", "Solid-state relay", /solid.?state relay|\bssr\b|photo.?mos/i, /^solid state relays/i, "solid state relay", "vrating irating viso rdson", "V=vrating A=irating"),
  c("opto", "Optocoupler", /opto.?(coupler|isolator)|photo.?coupler/i, /optoisolators|optocoupler/i, "optocoupler", "viso ctr vrating iout channels", "V=vrating A=iout"),
  c("isocan", "Isolated CAN transceiver", /isolat\w*.*\bcan\b|\bcan\b.*isolat/i, /^isolated can/i, "isolated CAN transceiver", "viso supply datarate", "V=supply bps=datarate"),
  c("iso485", "Isolated RS-485 transceiver", /isolat\w*.*rs-?4(85|22)|rs-?4(85|22).*isolat/i, /^isolated rs-485/i, "isolated RS485", "viso supply datarate", "V=supply bps=datarate"),
  c("isogate", "Isolated gate driver", /isolat\w*.*gate.?driv|gate.?driv.*isolat/i, /^(isolators - gate|gate drive opto)/i, "isolated gate driver", "viso supply gpk iout tpd", "V=supply A=gpk"),
  c("isodcdc", "Isolated DC-DC module", /isolat\w*.*(dc|power|supply|converter|module)/i, /^isolated power modules/i, "isolated DC-DC", "supply vout iout pout viso", "V=supply A=iout W=pout"),
  c("isolator", "Digital isolator", /isolat\w*/i, /^(digital isolators|i2c isolators)/i, "digital isolator", "channels viso datarate tpd supply", "V=supply bps=datarate"),
  // Motor and gate drive
  c("gatedriver", "Gate driver", /gate.?driver|(half|full).?bridge driver|pre.?driver/i, /^(gate driv|brushless dc|motor driver ics)/i, "gate drivers|three phase gate driver|motor gate driver", "supply gpk channels tpd iq", "V=supply A=gpk", { accept: /gate.?driv|pre.?driv/i }),
  c("stepper", "Stepper motor driver", /stepper/i, /^stepper motor driver/i, "stepper motor driver", "supply iout rdson", "V=supply A=iout", { accept: /motor|stepper/i }),
  c("bldc", "Brushless motor driver", /(bldc|brushless|three.?phase|3.?phase).*(driver|controller|motor)|(motor|driver).*(bldc|brushless)/i, /^(brushless dc|motor driver ics)/i, "BLDC motor driver|motor driver", "supply iout rdson iq", "V=supply A=iout", { accept: /motor/i }),
  c("motor", "Motor driver", /motor.*(driver|controller)|h.?bridge/i, /^(brushed dc|brushless dc|stepper motor|motor driver ics)/i, "motor driver", "supply iout rdson iq", "V=supply A=iout", { accept: /motor/i }),
  // Power
  c("charger", "Battery charger / management", /charg(er|ing|e) .*|batter(y|ies).*(charg|manag|protect|monitor|gauge)|\bbms\b|fuel gauge|(li-?ion|lipo|lithium).*(ic|charg|protect)/i, /^battery management/i, "battery management", "supply irating iq cells", "V=supply A=irating"),
  c("ledriver", "LED driver", /led.*(driver|controller)|(driver|controller).*\bleds?\b|constant current driver/i, /^led drivers/i, "LED driver", "supply iout channels fsw", "V=supply A=iout"),
  c("buckboost", "Buck-boost converter", /buck.?boost|sepic/i, /^(dc-dc con)/i, "buck-boost", "vin vout iout fsw iq", "V=vin A=iout Hz=fsw", { accept: /DC-DC/i, endpoint: "buck_boost_converters", need: ["Topology", "Buck-boost", "buck.?boost|sepic|(step.?down\\W+(type\\W*)?step.?up)"] }),
  c("dcmodule", "DC-DC power module", /(dc.?dc|buck|power|step.?down).*module/i, /^(dc-dc power modules|power modules)/i, "DC-DC module", "supply vout iout pout", "V=supply A=iout"),
  c("buck", "Buck converter", /\bbuck\b|step.?down|switching regulator|dc.?dc|\bsmps\b/i, /^(dc-dc con)/i, "buck converter|DC-DC Converters buck", "vin vout iout fsw iq", "V=vin A=iout Hz=fsw", { accept: /^(?=.*(buck|step.?down))(?=.*(DC-?DC|switching|regulator|convert))/i, need: ["Topology", "Buck", "\\bbuck\\b|step.?down"] }),
  c("boost", "Boost converter", /\bboost\b|step.?up/i, /^(dc-dc con)/i, "boost converter", "vin vout iout fsw iq", "V=vin A=iout Hz=fsw", { accept: /boost|step.?up/i, endpoint: "boost_converters", need: ["Topology", "Boost", "\\bboost\\b|step.?up"] }),
  c("chargepump", "Charge pump", /charge pump|voltage inverter|negative (rail|voltage) gen/i, /^charge pumps/i, "charge pump", "supply vout iout fsw iq", "V=supply A=iout"),
  c("ldo", "LDO regulator", /\bldos?\b|linear reg|low.?drop/i, /(low drop out|ldo)/i, "LDO", "vin vout iout dropout iq psrr vnoise", "V=vout A=iout", { accept: /linear|low.?drop|LDO/i, merit: ["dropout", "low"] }),
  c("vref", "Voltage reference", /voltage ref|\bvref\b|reference ic|\d\s*v ref(erence)?\b|shunt reg/i, /^voltage references/i, "voltage reference", "vout tolerance iout iq supply", "V=vout %=tolerance ppm=tcr", { merit: ["tolerance", "low"] }),
  c("loadswitch", "Load / high-side switch", /load.?switch|(high|low).?side switch|e-?fuse|power.?(distribution )?switch(?!ing)|hot.?swap/i, /^power distribution switches/i, "load switch", "supply ioffb rdson channels", "V=supply A=ioffb"),
  c("acdc", "AC-DC controller", /ac.?dc.*(controller|ic|converter)|flyback|\bpfc\b|offline (switch|conv)/i, /^ac-dc controllers/i, "AC-DC controller", "vrating iout fsw power supply", "V=supply A=iout"),
  c("acdcmod", "AC-DC power module", /(ac.?dc|mains).*(module|supply)|mains to \d/i, /^ac-dc power modules/i, "AC-DC module", "vout iout pout", "V=vout A=iout W=pout"),
  c("supervisor", "Supervisor / reset IC", /supervis|reset ic|voltage (monitor|detector)|brown.?out|watchdog/i, /^(supervisor and reset|monitors and reset)/i, "voltage supervisor", "vtrip supply iq channels", "V=vtrip"),
  c("poe", "PoE controller", /\bpoe\b|power over ethernet/i, /^power over ethernet/i, "PoE controller", "supply iout", "V=supply"),
  // Transistors
  c("gan", "GaN transistor", /\bgan\b/i, /^gallium|gan transistors/i, "GaN transistor", "vds id rdson qg", "V=vds A=id Ω=rdson C=qg"),
  c("sicfet", "SiC MOSFET", /\bsic\b.*(fet|mosfet)|silicon carbide (fet|mosfet)/i, /^silicon carbide field/i, "SiC MOSFET", "vds id rdson qg", "V=vds A=id Ω=rdson C=qg"),
  c("igbt", "IGBT", /\bigbt\b/i, /^igbt/i, "IGBT", "vceo ic vcesat power", "V=vceo A=ic W=power"),
  c("mosfet", "MOSFET", /mosfet|\b[np][- ]?(ch|chan|channel)\b|\b[np]?fets?\b/i, /^mosfets?$/i, "MOSFET", "vds id rdson vgsth qg power", "V=vds A=id Ω=rdson C=qg W=power", { accept: /MOSFET|FETs/i, endpoint: "mosfets", merit: ["rdson", "low"] }),
  c("digitaltr", "Digital transistor", /digital transistor|pre.?biased/i, /^digital transistors/i, "digital transistor", "vceo ic hfe power", "V=vceo A=ic W=power"),
  c("bjt", "Bipolar transistor", /\bbjt\b|\bnpn\b|\bpnp\b|bipolar|transistor|darlington/i, /^(bipolar transistors|darlington transistors)/i, "bipolar transistor", "vceo ic hfe vcesat ft power", "V=vceo A=ic W=power Hz=ft"),
  c("triac", "Thyristor / TRIAC", /\btriacs?\b|\bscr\b|thyristor/i, /^thyristors/i, "thyristor", "vrating irating itrig", "V=vrating A=irating"),
  // Amplifiers continued
  c("inamp", "Instrumentation amplifier", /instrumentation amp|\bin-?amp\b/i, /^instrumentation amp/i, "instrumentation amplifier", "supply gbw vos noise iq", "V=supply Hz=gbw"),
  c("audioamp", "Audio amplifier", /(audio|class[- ]?d|speaker|headphone).*amp/i, /^audio amp/i, "audio amplifier", "supply pout channels iq", "V=supply W=pout"),
  c("rfamp", "RF amplifier", /\blna\b|rf amp/i, /^(low noise amplifiers|rf amplifiers)/i, "RF amplifier", "freq gain supply iq", "V=supply Hz=freq"),
  c("opamp", "Op-amp", /op.?amps?\b|operational amp|low.?noise amp|\bamplifier\b|\brrio\b/i, /^(operational amp|precision op|fet input amp)/i, "operational amplifier|precision op amp", "supply gbw noise vos iq channels", "V=supply Hz=gbw", { accept: /op.?amp|operational/i }),
  c("comparator", "Comparator", /comparators?\b/i, /^comparators/i, "comparator", "supply tpd vos iq channels", "V=supply s=tpd"),
  // Interface
  c("can", "CAN transceiver", /\bcan(.?fd)?\b.*(transceiver|phy|driver)|(?<!(choke|filter|esd|tvs|protect).*)can.?bus|transceiver.*\bcan\b/i, /^(can transceivers|can ics)/i, "CAN transceiver", "supply datarate iq", "V=supply bps=datarate", { accept: /CAN/ }),
  c("rs485", "RS-485 / RS-422 transceiver", /rs-?4(85|22)/i, /^rs-485/i, "RS485 transceiver", "supply datarate iq", "V=supply bps=datarate"),
  c("rs232", "RS-232 transceiver", /rs-?232|max232/i, /^rs232/i, "RS232 transceiver", "supply datarate iq", "V=supply bps=datarate"),
  c("lin", "LIN transceiver", /\blin\b.*(bus|transceiver)|transceiver.*\blin\b/i, /^lin transceivers/i, "LIN transceiver", "supply datarate iq", "V=supply bps=datarate"),
  c("usbbridge", "USB-to-serial bridge", /usb.*(uart|serial|bridge)|(uart|serial).*usb/i, /^usb converters/i, "USB to UART", "supply datarate", "V=supply bps=datarate"),
  c("usbhub", "USB hub controller", /usb.*hub/i, /^usb hub/i, "USB hub", "supply", "V=supply"),
  c("ethphy", "Ethernet PHY", /ethernet.*(phy|transceiver)|\bphy\b/i, /^ethernet (transceivers|controllers)/i, "Ethernet transceiver", "supply datarate", "V=supply bps=datarate"),
  c("levelshift", "Level shifter", /level.?(shift|translat|convert)|voltage translat|\d\s*v (to|and|<->) \d(\.\d)?\s*v logic/i, /^translators/i, "level translator", "channels datarate supply", "V=supply bps=datarate"),
  c("ioexp", "I/O expander", /(i\/?o|gpio|port).?expander/i, /^i\/o expanders/i, "I/O expander", "gpio supply iq", "V=supply"),
  c("mux", "Analog switch / multiplexer", /analog (switch|mux)|multiplexer|\bmux\b/i, /^analog switches/i, "analog multiplexer", "channels rdson supply gbw", "V=supply Ω=rdson Hz=gbw"),
  // Data conversion, clocks, memory
  c("adc", "ADC", /\badcs?\b|analog.to.digital/i, /^analog to digital/i, "ADC", "bits sps channels supply iq", "V=supply Hz=sps", { accept: /ADC|analog to digital/i, endpoint: "adcs" }),
  c("dac", "DAC", /\bdacs?\b|digital.to.analog/i, /^digital to analog/i, "DAC", "bits channels supply iq", "V=supply Hz=sps", { endpoint: "dacs" }),
  c("digipot", "Digital potentiometer", /digi(tal)?.?pot/i, /^digital potentiometers/i, "digital potentiometer", "resistance channels bits supply", "V=supply Ω=resistance"),
  c("rtc", "Real-time clock", /real.?time clock|\brtc\b|keep time/i, /^real-time clocks/i, "real time clock", "supply iq stability", "V=supply"),
  c("eeprom", "EEPROM", /eeprom|store settings/i, /^eeprom/i, "EEPROM", "memory supply clock iq", "V=supply B=memory Hz=clock"),
  c("norflash", "Flash memory", /(nor|spi|qspi|serial).?flash|flash (memory|chip|ic)|\bw25q/i, /^nor flash/i, "NOR flash", "memory supply clock iq", "V=supply B=memory Hz=clock"),
  c("nand", "NAND flash / eMMC", /\bnand\b(?!.*gate)|\bemmc\b/i, /^(nand flash|emmc)/i, "NAND flash", "memory supply", "V=supply B=memory"),
  c("fram", "FRAM", /\bfe?ram\b/i, /^fram/i, "FRAM", "memory supply clock", "V=supply B=memory"),
  c("sram", "SRAM", /\bsram\b(?!.*(mcu|micro|flash|cortex))/i, /^sram/i, "SRAM", "memory supply iq", "V=supply B=memory"),
  c("dram", "DRAM", /\b(sd|d)ram\b|\bddr\d?\b/i, /^(ddr sdram|dram|sdram)/i, "SDRAM", "memory clock supply", "V=supply B=memory Hz=clock"),
  c("timer", "Timer", /\b555\b|timer ic/i, /^timers/i, "555 timer", "supply freq iq", "V=supply"),
  c("oscillator", "Oscillator", /oscillator|\btcxo\b|\bmems osc/i, /^(crystal oscillators|programmable osc|temperature compensated|oscillators|voltage-controlled)/i, "crystal oscillator", "freq stability supply iq", "Hz=freq ppm=stability V=supply"),
  c("crystal", "Crystal", /crystal|\bxtal\b|resonator/i, /^(crystals|ceramic resonators)$/i, "crystal", "freq load stability esr", "Hz=freq F=load ppm=stability Ω=esr", { accept: /crystal|oscillator/i }),
  c("clockgen", "Clock generator / buffer", /clock (gen|buffer|synth|distrib)|\bpll\b/i, /^clock (gen|buffers)/i, "clock generator", "freq supply", "V=supply Hz=freq"),
  // Logic
  c("gate", "Logic gate", /\b(n?and|x?n?or|not)\b.?gates?|logic gate|schmitt|inverter/i, /^(logic gates|inverters|gates)/i, "logic gate", "channels tpd supply iq", "V=supply s=tpd"),
  c("shiftreg", "Shift register", /shift reg/i, /^shift registers/i, "shift register", "bits supply tpd", "V=supply"),
  c("flipflop", "Flip-flop / latch", /flip.?flop|\blatch\b/i, /^(flip flops|latches)/i, "flip flop", "channels tpd supply", "V=supply"),
  c("logicbuf", "Buffer / bus transceiver", /(line|bus|tri-?state|logic).?(buffer|driver|transceiver)|\bbuffer\b/i, /^buffers, drivers/i, "logic buffer", "channels bits tpd supply", "V=supply s=tpd"),
  // Wireless and processors
  c("lora", "LoRa module", /\blora(wan)?\b/i, /^lora modules/i, "LoRa module", "freq supply", "V=supply Hz=freq"),
  c("gnss", "GNSS module", /\bgps\b|\bgnss\b/i, /^gnss/i, "GNSS module", "supply", "V=supply"),
  c("ble", "Bluetooth module", /bluetooth|\bble\b/i, /^(bluetooth modules|rf transceiver ics|wi[- ]?fi modules)/i, "Bluetooth module", "supply freq", "V=supply"),
  c("wifi", "Wi-Fi module", /esp32|esp8266|wi-?fi|zigbee|wireless module/i, /^(wi[- ]?fi modules|zig ?bee modules|bluetooth modules|rf transceiver ics)/i, "WiFi module", "supply freq", "V=supply", { need: ["Radio", "Wi-Fi", "wi-?fi|802\\.11|\\bESP(32|8266|-)|zigbee|bluetooth|2\\.4\\d* ?GHz"], accept: /wifi|wi-fi|bluetooth|RF |ESP32/i }),
  c("antenna", "Antenna", /antenna/i, /^antennas/i, "antenna", "freq gain", "Hz=freq"),
  c("fpga", "FPGA / CPLD", /\bfpga\b|\bcpld\b/i, /^programmable logic/i, "FPGA", "supply", "V=supply"),
  c("mcu", "Microcontroller", /\bmcus?\b|micro.?controller|cortex|stm32|atmega|attiny|rp2040|risc-?v|\bpic1\d/i, /^(microcontroller|digital signal proc)/i, "microcontroller", "clock flash ram gpio supply", "V=supply Hz=clock B=flash", { accept: /microcontroller|MCU/i, endpoint: "microcontrollers" }),
  // Sensors
  c("halllinear", "Linear Hall sensor", /linear hall/i, /^linear hall/i, "linear hall sensor", "supply iq", "V=supply"),
  c("currentsensor", "Hall current sensor", /(hall|isolated).*current sens|current sensor/i, /^current sensors/i, "current sensor", "supply irating", "V=supply A=irating"),
  c("hall", "Hall sensor", /\bhall\b|how fast|\brpm\b|wheel|magnet(ic)? (sens|switch)/i, /^(hall switches|hall sensor)/i, "hall sensor", "supply iout iq", "V=supply A=iout"),
  c("magenc", "Magnetic encoder", /magnetic (angle|encoder|position)|angle sensor/i, /^(magnetic angle|position sensors|3d magnetic)/i, "magnetic angle sensor", "supply bits iq", "V=supply"),
  c("thermistor", "Thermistor", /thermistor|\bntc\b/i, /^ntc thermistors/i, "NTC thermistor", "resistance tolerance power", "Ω=resistance %=tolerance"),
  c("humidity", "Humidity sensor", /humidity|moisture/i, /^temperature and humidity/i, "humidity sensor", "supply iq", "V=supply"),
  c("tempsensor", "Temperature sensor", /temperature sens|temp sens|thermal sens|thermometer|how (hot|cold)|measure temp/i, /^temperature sensors/i, "temperature sensor", "accuracy supply iq", "V=supply ℃=accuracy", { merit: ["accuracy", "low"] }),
  c("imu", "Accelerometer / IMU", /accelerat|acceleromet|\btilt\b|orientation|\bimu\b|gyro|vibration sens/i, /^accelerometers|gyroscope|attitude/i, "accelerometer", "supply iq bits", "V=supply"),
  c("pressure", "Pressure sensor", /pressure|altitude|baromet/i, /^pressure sensors/i, "pressure sensor", "supply iq", "V=supply"),
  c("light", "Ambient light sensor", /ambient light|light (level|sensor)|brightness sens/i, /^(ambient light|photoresistors)/i, "ambient light sensor", "supply iq", "V=supply"),
  c("touch", "Touch sensor", /touch.*(sens|key|button|ic)|capacitive touch/i, /^touch sensors/i, "touch sensor", "channels supply iq", "V=supply"),
  c("photodiode", "Photodiode / phototransistor", /photo.?(diode|transistor)/i, /^(photodiodes|phototransistors)/i, "photodiode", "wavelength vrating", "V=vrating m=wavelength"),
  c("mic", "Microphone", /microphone|\bmic\b/i, /microphones/i, "microphone", "supply iq", "V=supply"),
  // Protection and diodes
  c("polyfuse", "Resettable fuse", /resettable|poly.?fuse|\bptc\b|\bpptc\b/i, /^resettable fuses/i, "resettable fuse", "ihold itrip vrating", "V=vrating A=ihold"),
  c("fuse", "Fuse", /\bfuses?\b/i, /^(disposable fuses|automotive fuses|fuses)$/i, "fuse", "irating vrating", "V=vrating A=irating"),
  c("varistor", "Varistor", /varistor|\bmov\b/i, /^varistors/i, "varistor", "vrating clamp ipp", "V=vrating A=ipp"),
  c("tvs", "TVS / ESD protection", /\btvs\b|\besd\b|transient|surge/i, /^(electrostatic and surge|esd protection|tvs)/i, "TVS diode", "standoff clamp ipp ppp cj channels", "V=standoff A=ipp W=ppp F=cj", { accept: /TVS|ESD/i }),
  c("zener", "Zener diode", /zener/i, /^zener/i, "zener diode", "vz power tolerance", "V=vz W=power %=tolerance"),
  c("bridge", "Bridge rectifier", /bridge rect|rectifier bridge|diode bridge/i, /^bridge rect/i, "bridge rectifier", "vrating irating vf", "V=vrating A=irating"),
  c("sicdiode", "SiC diode", /\bsic\b.*diode|silicon carbide.*diode/i, /^si ?c diodes/i, "SiC diode", "vrating irating vf", "V=vrating A=irating"),
  c("schottky", "Schottky diode", /schottky/i, /^schottky/i, "schottky diode", "vrating irating vf ileak", "V=vrating A=irating", { accept: /diode|rectifier/i, merit: ["vf", "low"] }),
  c("fastdiode", "Fast / switching diode", /(fast|switching|signal|small.signal).*(diode|rectifier)|ultra.?fast/i, /^(fast recovery|switching diode|diodes - fast)/i, "fast recovery diode", "vrating irating vf trr", "V=vrating A=irating s=trr"),
  c("diode", "Diode", /diodes?\b|rectifier/i, /^(diodes - general|schottky|fast recovery|switching diode|super barrier)/i, "diode", "vrating irating vf trr", "V=vrating A=irating s=trr", { accept: /diode|rectifier/i, endpoint: "diodes" }),
  // Passives
  c("bead", "Ferrite bead", /ferrite|\bbeads?\b/i, /^ferrite beads/i, "ferrite bead", "zfreq irating dcr", "Ω=zfreq A=irating", { accept: /ferrite/i }),
  c("cmc", "Common-mode choke", /common.?mode (choke|filter|inductor)|\bcmc\b/i, /^common mode filters/i, "common mode choke", "zfreq irating dcr vrating", "Ω=zfreq A=irating V=vrating"),
  c("inductor", "Inductor", /inductors?\b|\bchoke\b|\d\s*[unµm]h\b/i, /^(power inductors|inductors \(smd\)|color ring)/i, "power inductor|inductor", "inductance irating isat dcr tolerance", "H=inductance A=irating Ω=dcr %=tolerance", { accept: /inductor/i, merit: ["dcr", "low"] }),
  c("supercap", "Supercapacitor", /super.?cap|ultra.?cap/i, /super ?cap|double layer/i, "supercapacitor", "capacitance vrating esr", "F=capacitance V=vrating"),
  c("safetycap", "Safety capacitor", /\b[xy][12]\b.*cap|safety cap/i, /^(safety cap|suppression cap)/i, "safety capacitor", "capacitance vrating tolerance", "F=capacitance V=vrating"),
  c("elcap", "Electrolytic capacitor", /electrolytic|polymer.*cap|\balumin(i)?um cap/i, /^(aluminum electro|polymer alum|hybrid alum|horn-type)/i, "electrolytic capacitor", "capacitance vrating esr ripple life", "F=capacitance V=vrating Ω=esr A=ripple", { accept: /capacitor/i }),
  c("tantcap", "Tantalum capacitor", /tantalum/i, /^tantalum/i, "tantalum capacitor", "capacitance vrating esr tolerance", "F=capacitance V=vrating Ω=esr", { accept: /capacitor/i }),
  c("filmcap", "Film capacitor", /film cap|polypropylene|\bcbb\b/i, /^(film cap|polypropylene|metallized)/i, "film capacitor", "capacitance vrating tolerance", "F=capacitance V=vrating", { accept: /capacitor/i }),
  c("capacitor", "Ceramic capacitor", /ceramic cap|capacitors?\b|\bmlcc\b|\bcaps?\b|\d\s*[pnuµ]f\b|\bx[567][rst]\b|\bc0g\b|\bnp0\b/i, /^(multilayer ceramic|through hole ceramic|ceramic disc)/i, "capacitor", "capacitance vrating tolerance", "F=capacitance V=vrating %=tolerance", { accept: /capacitor/i, endpoint: "capacitors" }),
  c("resnet", "Resistor array", /resistor (array|network|pack)|resistance network/i, /^resistor networks/i, "resistor array", "resistance channels tolerance power", "Ω=resistance %=tolerance W=power"),
  c("pot", "Potentiometer / trimmer", /potentiometer|trim.?pot|trimmer|variable resistor/i, /^potentiometers/i, "potentiometer", "resistance tolerance power", "Ω=resistance %=tolerance W=power"),
  // Connectors and electromechanical
  c("usbc", "USB connector", /usb.*(connector|receptacle|port|socket|jack|plug)|(connector|receptacle|socket|port).*usb|type.?c (connector|receptacle|port|socket|\d)|^\s*usb.?c\s*$/i, /^usb connectors/i, "USB-C connector", "pins irating vrating", "A=irating V=vrating", { accept: /type-?c|usb/i, endpoint: "usb_c_connectors" }),
  c("ffc", "FFC / FPC connector", /\bf[fp]c\b/i, /^(ffc, fpc|ffc \/ fpc)/i, "FPC connector", "pins pitch irating", "m=pitch A=irating V=vrating"),
  c("rj45", "Ethernet jack", /rj-?(45|11)|ethernet (jack|connector|port)|magjack/i, /^ethernet connectors/i, "RJ45", "", ""),
  c("coax", "RF connector", /\bsma\b.*(conn|jack)|u\.?fl|ipex|\bbnc\b|coax|rf connector/i, /^coaxial/i, "RF connector", "freq zfreq", "Hz=freq Ω=zfreq"),
  c("barrel", "DC power jack", /barrel|dc (power )?jack|power jack/i, /^dc power conn/i, "DC power jack", "irating vrating", "A=irating V=vrating"),
  c("termblock", "Terminal block", /terminal block|screw terminal|pluggable terminal|phoenix/i, /(terminal block)/i, "terminal block", "pins pitch irating vrating", "m=pitch A=irating V=vrating"),
  c("femaleheader", "Female header", /(female|socket).*header|header.*(female|socket)/i, /^female headers/i, "female header", "pins rows pitch irating", "m=pitch A=irating V=vrating"),
  c("idc", "IDC / box header", /\bidc\b|box header|shrouded/i, /^idc/i, "IDC connector", "pins rows pitch irating", "m=pitch A=irating"),
  c("header", "Pin header", /pin.?headers?|header|\b\d+x\d+\b.*(pin|header)/i, /^pin headers/i, "pin header", "pins rows pitch irating", "m=pitch A=irating V=vrating"),
  c("b2b", "Board-to-board connector", /board.?to.?board|mezzanine/i, /^(board-to-board|mezzanine)/i, "board to board connector", "pins pitch irating", "m=pitch A=irating"),
  c("wtb", "Wire-to-board connector", /\bjst\b|molex|wire.?to.?board|\bxt?-?\d\d\b conn|connector/i, /^wire to board conn/i, "wire to board connector", "pins rows pitch irating vrating", "m=pitch A=irating V=vrating"),
  c("relay", "Relay", /\brelays?\b/i, /^(power relays|signal relays|automotive relays|magnetic latching|reed relays)/i, "relay", "vcoil iswitch power", "V=vcoil A=iswitch"),
  c("tact", "Tactile switch", /tact(ile)?|push.?button|\bbutton\b/i, /^(tactile switches|pushbutton)/i, "tactile switch", "vrating irating", "V=vrating A=irating"),
  c("slidesw", "Slide / DIP / toggle switch", /(slide|dip|toggle|rocker|rotary|limit|micro).?switch/i, /^(slide|dip|toggle|rocker|rotary|limit) switches/i, "slide switch", "vrating irating pitch", "V=vrating A=irating"),
  c("rgbled", "RGB LED", /rgb.*led|led.*rgb|ws28\d\d|neopixel|addressable/i, /^rgb leds/i, "RGB LED", "vf mcd angle", "V=vf A=irating"),
  c("irled", "Infrared LED", /(ir|infra.?red).*(led|emitter)/i, /^infrared led/i, "infrared LED", "wavelength vf irating angle", "V=vf A=irating m=wavelength"),
  c("led", "LED", /\bleds?\b/i, /^(led indication|light emitting)/i, "LED", "vf mcd wavelength angle", "V=vf A=irating m=wavelength cd=mcd", { accept: /LED|light emitting/i, endpoint: "leds" }),
  c("buzzer", "Buzzer", /buzzer|beeper/i, /^buzzers/i, "buzzer", "vrating freq iq", "V=vrating Hz=freq"),
  // Last: "10k" alone is a resistor, but only once nothing else claimed it.
  c("resistor", "Resistor", /resistors?\b|\b\d+(\.\d+)?\s*(k|m|r)?(ω|ohms?)|\b\d+(\.\d+)?k\b|\b\d+[kr]\d\b/i, /^(chip resistor|through hole resistors|current sense \/ shunt)/i, "resistor", "resistance tolerance power vrating tcr", "Ω=resistance %=tolerance W=power V=vrating ppm=tcr", { accept: /resistor/i, endpoint: "resistors" }),
];

const byId = new Map(CATEGORIES.map((x) => [x.id, x]));
export function categoryById(id: string | null | undefined): Category | null {
  return byId.get(id ?? "") ?? null;
}

/** Families whose own section list names this catalogue section, most specific first. */
export function categoryForSection(section: string): CategoryId | null {
  const own: Record<string, string> = { "DC-DC Converters": "buck", "Brushless DC (Bldc) Motor Driver": "bldc", "Motor Driver ICs": "motor", "Chip Resistor - Surface Mount": "resistor", "Current Sense / Shunt Resistors": "shunt", "RF Transceiver ICs": "ble" };
  return own[section] ?? CATEGORIES.find((x) => x.sub.test(section))?.id ?? null;
}

const POWER = new Set(["buck", "boost", "buckboost", "ldo"]);
export const isPower = (id: CategoryId | null | undefined) => POWER.has(id ?? "");

/** Which spec a supplier attribute is, given the family (Supply Voltage is Vin on a regulator). */
export function specForAttr(name: string, unit: string, category: CategoryId | null): SpecKey | null {
  const id = `${name}|${unit}`;
  let key = attrKeys.get(id);
  if (key === undefined) {
    key = Object.keys(SPECS).find((k) => SPECS[k].unit === unit && SPECS[k].attr?.test(name)) ?? null;
    if (attrKeys.size < 20000) attrKeys.set(id, key);
  }
  return key === "supply" && isPower(category) ? "vin" : key;
}
const attrKeys = new Map<string, SpecKey | null>();
