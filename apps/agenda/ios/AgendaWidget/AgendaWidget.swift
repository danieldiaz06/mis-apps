import SwiftUI
import WidgetKit

// Widget "Hoy" de Agenda: eventos y recordatorios del día. Los datos los deja la app
// en la carpeta compartida (agenda.json); el widget calcula él mismo qué toca hoy.

// MARK: - Datos

struct Elemento: Decodable, Hashable {
  let k: String        // "e" evento, "r" recordatorio
  let t: String
  let dia: String      // AAAA-MM-DD (Madrid)
  let ult: String?     // último día que ocupa un evento
  let ini: Double?     // ms UTC (null = todo el día / sin hora)
  let fin: Double?
  let col: String      // #RRGGBB

  var inicio: Date? { ini.map { Date(timeIntervalSince1970: $0 / 1000) } }
  var termina: Date? { fin.map { Date(timeIntervalSince1970: $0 / 1000) } }
  var esEvento: Bool { k == "e" }
}

private struct Archivo: Decodable { let items: [Elemento] }

enum Almacen {
  static let grupoPorDefecto = "group.com.misapps.agenda"

  /// El identificador real del grupo está en el perfil con el que se firmó (Sideloadly puede cambiarlo).
  static var grupo: String {
    if let url = Bundle.main.url(forResource: "embedded", withExtension: "mobileprovision"),
       let datos = try? Data(contentsOf: url),
       let texto = String(data: datos, encoding: .isoLatin1),
       let a = texto.range(of: "<?xml"), let b = texto.range(of: "</plist>"),
       let plist = try? PropertyListSerialization.propertyList(
         from: Data(texto[a.lowerBound..<b.upperBound].utf8), format: nil) as? [String: Any],
       let ent = plist["Entitlements"] as? [String: Any],
       let grupos = ent["com.apple.security.application-groups"] as? [String],
       let g = grupos.first(where: { $0.contains("agenda") }) ?? grupos.first {
      return g
    }
    return grupoPorDefecto
  }

  /// nil si no hay datos (app aún no abierta o sin carpeta compartida).
  static func leer() -> [Elemento]? {
    guard let carpeta = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: grupo),
          let datos = try? Data(contentsOf: carpeta.appendingPathComponent("agenda.json")),
          let archivo = try? JSONDecoder().decode(Archivo.self, from: datos) else { return nil }
    return archivo.items
  }
}

enum Fechas {
  static let zona = TimeZone(identifier: "Europe/Madrid") ?? .current
  static var calendario: Calendar = {
    var c = Calendar(identifier: .gregorian)
    c.timeZone = zona
    c.locale = Locale(identifier: "es_ES")
    c.firstWeekday = 2
    return c
  }()

  private static func formato(_ f: String) -> DateFormatter {
    let d = DateFormatter()
    d.locale = Locale(identifier: "es_ES")
    d.timeZone = zona
    d.dateFormat = f
    return d
  }

  static let clave = formato("yyyy-MM-dd")
  static let hora = formato("HH:mm")
  static let diaSemana = formato("EEEE")
  static let mesCorto = formato("MMM")

  static func manana(de fecha: Date) -> Date {
    calendario.date(byAdding: .day, value: 1, to: calendario.startOfDay(for: fecha)) ?? fecha.addingTimeInterval(86400)
  }
}

/// Lo que se ve en un momento dado: lo de hoy que no ha terminado, ordenado.
func delDia(_ items: [Elemento], en ahora: Date) -> [Elemento] {
  let hoy = Fechas.clave.string(from: ahora)
  let visibles = items.filter { e in
    if e.esEvento {
      guard e.dia <= hoy, hoy <= (e.ult ?? e.dia) else { return false }
      if let f = e.termina { return f > ahora }
      return true
    }
    return e.dia <= hoy  // recordatorios de hoy y vencidos
  }
  func orden(_ e: Elemento) -> (Int, Double) {
    if e.esEvento && e.ini == nil { return (0, 0) }   // todo el día primero
    if let i = e.ini { return (1, i) }
    return (2, 0)                                      // recordatorios sin hora al final
  }
  return visibles.sorted { a, b in
    let (x, y) = (orden(a), orden(b))
    return x.0 != y.0 ? x.0 < y.0 : (x.1 != y.1 ? x.1 < y.1 : a.t < b.t)
  }
}

// MARK: - Línea de tiempo

struct Entrada: TimelineEntry {
  let date: Date
  let items: [Elemento]?

  static let ejemplo: [Elemento] = {
    let hoy = Fechas.clave.string(from: Date())
    let base = Fechas.calendario.startOfDay(for: Date()).timeIntervalSince1970 * 1000
    return [
      Elemento(k: "e", t: "Reunión de equipo", dia: hoy, ult: hoy, ini: base + 9.5 * 3_600_000, fin: base + 10.5 * 3_600_000, col: "#0A84FF"),
      Elemento(k: "e", t: "Comida con Ana", dia: hoy, ult: hoy, ini: base + 14 * 3_600_000, fin: base + 15.5 * 3_600_000, col: "#30D158"),
      Elemento(k: "r", t: "Comprar pan", dia: hoy, ult: nil, ini: base + 18 * 3_600_000, fin: nil, col: "#FF9F0A"),
    ]
  }()
}

struct Proveedor: TimelineProvider {
  func placeholder(in context: Context) -> Entrada { Entrada(date: Date(), items: Entrada.ejemplo) }

  func getSnapshot(in context: Context, completion: @escaping (Entrada) -> Void) {
    let items = Almacen.leer()
    completion(Entrada(date: Date(), items: context.isPreview && (items ?? []).isEmpty ? Entrada.ejemplo : items))
  }

  func getTimeline(in context: Context, completion: @escaping (Timeline<Entrada>) -> Void) {
    let items = Almacen.leer()
    let ahora = Date()
    let manana = Fechas.manana(de: ahora)
    // Una entrada en cada fin de evento de hoy (para que desaparezca) y otra a medianoche.
    var momentos = Set<Date>([ahora])
    for e in items ?? [] {
      for d in [e.inicio, e.termina].compactMap({ $0 }) where d > ahora && d < manana { momentos.insert(d) }
    }
    var entradas = momentos.sorted().prefix(40).map { Entrada(date: $0, items: items) }
    entradas.append(Entrada(date: manana, items: items))
    completion(Timeline(entries: entradas, policy: .after(manana)))
  }
}

// MARK: - Vistas

extension Color {
  init(hex: String) {
    let v = UInt64(hex.dropFirst(), radix: 16) ?? 0x5156DB
    self.init(red: Double((v >> 16) & 0xFF) / 255, green: Double((v >> 8) & 0xFF) / 255, blue: Double(v & 0xFF) / 255)
  }
}

struct Acento {
  static func de(_ esquema: ColorScheme) -> Color {
    esquema == .dark ? Color(hex: "#8E92F7") : Color(hex: "#5156DB")
  }
}

struct Fila: View {
  let e: Elemento
  let ahora: Date
  var compacta = false
  @Environment(\.colorScheme) private var esquema

  var body: some View {
    let enCurso = e.esEvento && (e.inicio.map { $0 <= ahora } ?? false) && (e.termina.map { $0 > ahora } ?? false)
    let vencido = !e.esEvento && e.dia < Fechas.clave.string(from: ahora)
    HStack(alignment: .top, spacing: 6) {
      Group {
        if e.esEvento {
          Circle().fill(Color(hex: e.col)).frame(width: 7, height: 7)
        } else {
          Circle().strokeBorder(Color(hex: e.col), lineWidth: 1.5).frame(width: 8, height: 8)
        }
      }
      .padding(.top, compacta ? 5 : 5.5)
      VStack(alignment: .leading, spacing: 0) {
        Text(e.t)
          .font(.system(size: compacta ? 13 : 14, weight: .medium))
          .lineLimit(1)
          .foregroundStyle(.primary)
        if !compacta || enCurso || vencido {
          Text(detalle(enCurso: enCurso, vencido: vencido))
            .font(.system(size: 11.5))
            .monospacedDigit()
            .lineLimit(1)
            .foregroundStyle(vencido ? Color.red : (enCurso ? Acento.de(esquema) : Color.secondary))
        }
      }
      Spacer(minLength: 0)
    }
  }

  private func detalle(enCurso: Bool, vencido: Bool) -> String {
    if vencido { return e.inicio.map { "Vencido · \(Fechas.hora.string(from: $0))" } ?? "Vencido" }
    guard let i = e.inicio else { return e.esEvento ? "Todo el día" : "Recordatorio" }
    if let f = e.termina {
      let rango = "\(Fechas.hora.string(from: i)) – \(Fechas.hora.string(from: f))"
      return enCurso ? "Ahora · \(rango)" : rango
    }
    return Fechas.hora.string(from: i)
  }
}

struct CabeceraFecha: View {
  let fecha: Date
  var grande = false
  @Environment(\.colorScheme) private var esquema

  var body: some View {
    VStack(alignment: .leading, spacing: -2) {
      Text(Fechas.diaSemana.string(from: fecha).capitalized(with: Locale(identifier: "es_ES")))
        .font(.system(size: 12, weight: .semibold))
        .foregroundStyle(Acento.de(esquema))
      Text("\(Fechas.calendario.component(.day, from: fecha))")
        .font(.system(size: grande ? 34 : 30, weight: .bold))
        .monospacedDigit()
        .foregroundStyle(.primary)
    }
  }
}

struct Vacio: View {
  let sinDatos: Bool
  var body: some View {
    Text(sinDatos ? "Abre Agenda para ver tu día" : "Nada más por hoy")
      .font(.system(size: 12))
      .foregroundStyle(.secondary)
      .frame(maxWidth: .infinity, alignment: .leading)
  }
}

struct VistaHoy: View {
  let entrada: Entrada
  @Environment(\.widgetFamily) private var familia

  var body: some View {
    let lista = delDia(entrada.items ?? [], en: entrada.date)
    switch familia {
    case .accessoryInline:
      Text(lista.first.map { e in e.inicio.map { "\(Fechas.hora.string(from: $0)) \(e.t)" } ?? e.t } ?? "Nada más por hoy")
    case .accessoryRectangular:
      VStack(alignment: .leading, spacing: 1) {
        if let e = lista.first {
          Text(e.inicio.map { Fechas.hora.string(from: $0) } ?? (e.esEvento ? "Todo el día" : "Hoy"))
            .font(.system(size: 12, weight: .semibold)).monospacedDigit()
          Text(e.t).font(.system(size: 14, weight: .medium)).lineLimit(2)
        } else {
          Text("Hoy").font(.system(size: 12, weight: .semibold))
          Text("Nada más por hoy").font(.system(size: 14))
        }
      }
      .frame(maxWidth: .infinity, alignment: .leading)
    case .systemSmall:
      VStack(alignment: .leading, spacing: 6) {
        CabeceraFecha(fecha: entrada.date)
        Spacer(minLength: 0)
        if lista.isEmpty { Vacio(sinDatos: entrada.items == nil) }
        ForEach(Array(lista.prefix(2)), id: \.self) { Fila(e: $0, ahora: entrada.date, compacta: true) }
        if lista.count > 2 { Mas(n: lista.count - 2) }
      }
      .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    case .systemMedium:
      HStack(alignment: .top, spacing: 14) {
        VStack(alignment: .leading) {
          CabeceraFecha(fecha: entrada.date)
          Spacer(minLength: 0)
          Text(resumen(lista)).font(.system(size: 11)).foregroundStyle(.secondary)
        }
        .frame(width: 78, alignment: .leading)
        VStack(alignment: .leading, spacing: 7) {
          if lista.isEmpty {
            Spacer(minLength: 0)
            Vacio(sinDatos: entrada.items == nil)
          }
          ForEach(Array(lista.prefix(3)), id: \.self) { Fila(e: $0, ahora: entrada.date) }
          if lista.count > 3 { Mas(n: lista.count - 3) }
          Spacer(minLength: 0)
        }
      }
      .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    default:
      VStack(alignment: .leading, spacing: 9) {
        HStack(alignment: .lastTextBaseline) {
          CabeceraFecha(fecha: entrada.date, grande: true)
          Spacer()
          Text(resumen(lista)).font(.system(size: 12)).foregroundStyle(.secondary)
        }
        Divider()
        if lista.isEmpty { Vacio(sinDatos: entrada.items == nil) }
        ForEach(Array(lista.prefix(7)), id: \.self) { Fila(e: $0, ahora: entrada.date) }
        if lista.count > 7 { Mas(n: lista.count - 7) }
        Spacer(minLength: 0)
      }
      .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }
  }

  private func resumen(_ l: [Elemento]) -> String {
    let ev = l.filter(\.esEvento).count, rec = l.count - ev
    var partes: [String] = []
    if ev > 0 { partes.append(ev == 1 ? "1 evento" : "\(ev) eventos") }
    if rec > 0 { partes.append(rec == 1 ? "1 recordatorio" : "\(rec) recordatorios") }
    return partes.isEmpty ? "Día libre" : partes.joined(separator: "\n")
  }
}

struct Mas: View {
  let n: Int
  var body: some View {
    Text("y \(n) más").font(.system(size: 11)).foregroundStyle(.secondary)
  }
}

struct HoyWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "AgendaHoy", provider: Proveedor()) { entrada in
      VistaHoy(entrada: entrada)
        .containerBackground(for: .widget) { Color(uiColor: .systemBackground) }
    }
    .configurationDisplayName("Hoy")
    .description("Tus eventos y recordatorios de hoy.")
    .supportedFamilies([.systemSmall, .systemMedium, .systemLarge, .accessoryRectangular, .accessoryInline])
  }
}

@main
struct AgendaWidgets: WidgetBundle {
  var body: some Widget { HoyWidget() }
}
