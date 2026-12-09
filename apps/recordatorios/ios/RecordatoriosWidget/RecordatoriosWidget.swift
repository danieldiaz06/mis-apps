import AppIntents
import CryptoKit
import SwiftUI
import UIKit
import WidgetKit

// Widget de la app Recordatorios, con el aspecto del widget Recordatorios de Apple:
// el número de pendientes arriba y la lista con un círculo del color de cada lista.
// Los datos salen del servidor (…/asistente/<clave>/widget?tipo=recordatorios), de la carpeta
// compartida con la app (recordatorios.json) o de la última copia guardada.

// MARK: - Datos

struct Recordatorio: Decodable, Hashable {
  let t: String
  let l: String         // nombre de la lista
  let col: String       // #RRGGBB
  let dia: String?      // AAAA-MM-DD (Madrid) o nil
  let ini: Double?      // ms UTC si tiene hora

  var color: Color { Color(hex: col) }
  var hora: Date? { ini.map { Date(timeIntervalSince1970: $0 / 1000) } }
}

private struct Archivo: Decodable {
  let n: Int?
  let items: [Recordatorio]
}

struct Lectura {
  enum Estado { case ok, sinDatos, enlaceNoValido, sinConexion }
  let items: [Recordatorio]
  let total: Int
  let estado: Estado
}

enum Almacen {
  static let grupoPorDefecto = "group.com.misapps.recordatorios"
  static let archivo = "recordatorios.json"
  static let tipo = "recordatorios"

  static var grupo: String {
    if let url = Bundle.main.url(forResource: "embedded", withExtension: "mobileprovision"),
       let datos = try? Data(contentsOf: url),
       let texto = String(data: datos, encoding: .isoLatin1),
       let a = texto.range(of: "<?xml"), let b = texto.range(of: "</plist>"),
       let plist = try? PropertyListSerialization.propertyList(
         from: Data(texto[a.lowerBound..<b.upperBound].utf8), format: nil) as? [String: Any],
       let ent = plist["Entitlements"] as? [String: Any],
       let grupos = ent["com.apple.security.application-groups"] as? [String],
       let g = grupos.first(where: { $0.contains("recordatorios") }) ?? grupos.first {
      return g
    }
    return grupoPorDefecto
  }

  static var servidor: String? {
    guard let s = Bundle.main.object(forInfoDictionaryKey: "AgendaServidor") as? String,
          s.hasPrefix("https://") else { return nil }
    return s
  }

  /// La misma clave que calcula la app (AppDelegate.swift) y registra al abrirse.
  static var claveDispositivo: String? {
    guard let id = UIDevice.current.identifierForVendor?.uuidString else { return nil }
    let resumen = SHA256.hash(data: Data("agenda-widget-v1:\(id)".utf8))
    return resumen.map { String(format: "%02x", $0) }.joined()
  }

  static func enlacePegado(_ enlace: String?) -> String? {
    guard let e = enlace?.trimmingCharacters(in: .whitespacesAndNewlines), !e.isEmpty else { return nil }
    return e
  }

  static func direccion(_ enlace: String?) -> String? {
    if let e = enlacePegado(enlace) { return e }
    guard let s = servidor, let c = claveDispositivo else { return nil }
    return "\(s)/functions/v1/asistente/\(c)"
  }

  private static let claveCopia = "ultimaCopia"

  static func leer(enlace: String?) async -> Lectura {
    let local = leerGrupo()
    guard let url = direccion(enlace) else { return local ?? copia() ?? Lectura(items: [], total: 0, estado: .sinDatos) }
    let (archivo, noValido) = await descargar(url)
    if let archivo { return Lectura(items: archivo.items, total: archivo.n ?? archivo.items.count, estado: .ok) }
    if let local { return local }
    if noValido && enlacePegado(enlace) != nil { return Lectura(items: [], total: 0, estado: .enlaceNoValido) }
    if noValido { return Lectura(items: [], total: 0, estado: .sinDatos) }
    return copia() ?? Lectura(items: [], total: 0, estado: .sinConexion)
  }

  private static func copia() -> Lectura? {
    guard let datos = UserDefaults.standard.data(forKey: claveCopia),
          let a = try? JSONDecoder().decode(Archivo.self, from: datos) else { return nil }
    return Lectura(items: a.items, total: a.n ?? a.items.count, estado: .ok)
  }

  private static func descargar(_ enlace: String) async -> (Archivo?, Bool) {
    var base = enlace.trimmingCharacters(in: .whitespacesAndNewlines)
    while base.hasSuffix("/") { base.removeLast() }
    if !base.hasSuffix("/widget") { base += "/widget" }
    guard let url = URL(string: "\(base)?tipo=\(tipo)"), url.scheme == "https" else { return (nil, true) }
    let peticion = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 15)
    do {
      let (datos, respuesta) = try await URLSession.shared.data(for: peticion)
      let codigo = (respuesta as? HTTPURLResponse)?.statusCode ?? 0
      if codigo == 403 || codigo == 404 { return (nil, true) }
      guard codigo == 200, let a = try? JSONDecoder().decode(Archivo.self, from: datos) else { return (nil, false) }
      UserDefaults.standard.set(datos, forKey: claveCopia)
      return (a, false)
    } catch {
      return (nil, false)
    }
  }

  static func leerGrupo() -> Lectura? {
    guard let carpeta = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: grupo),
          let datos = try? Data(contentsOf: carpeta.appendingPathComponent(archivo)),
          let a = try? JSONDecoder().decode(Archivo.self, from: datos) else { return nil }
    return Lectura(items: a.items, total: a.n ?? a.items.count, estado: .ok)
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
  static let hora = formato("H:mm")
  static let corta = formato("d/M/yy")
  static let diaSemana = formato("EEEE")

  /// "Hoy, 18:00", "Mañana", "Ayer", "lunes" o "12/1/27", como en Recordatorios.
  static func texto(_ r: Recordatorio, ahora: Date) -> String? {
    guard let dia = r.dia, let fecha = clave.date(from: dia) else { return nil }
    let hoy = calendario.startOfDay(for: ahora)
    let dias = calendario.dateComponents([.day], from: hoy, to: fecha).day ?? 0
    let base: String
    switch dias {
    case 0: base = "Hoy"
    case 1: base = "Mañana"
    case -1: base = "Ayer"
    case 2...6: base = diaSemana.string(from: fecha).capitalized(with: Locale(identifier: "es_ES"))
    default: base = corta.string(from: fecha)
    }
    if let h = r.hora { return "\(base), \(hora.string(from: h))" }
    return base
  }

  /// Vencido: su día ya pasó o, si tiene hora, la hora ya pasó.
  static func vencido(_ r: Recordatorio, ahora: Date) -> Bool {
    if let h = r.hora { return h < ahora }
    guard let dia = r.dia else { return false }
    return dia < clave.string(from: ahora)
  }
}

extension Color {
  init(hex: String) {
    let v = UInt64(hex.dropFirst(), radix: 16) ?? 0x0A84FF
    self.init(red: Double((v >> 16) & 0xFF) / 255, green: Double((v >> 8) & 0xFF) / 255, blue: Double(v & 0xFF) / 255)
  }
}

// MARK: - Línea de tiempo

struct Entrada: TimelineEntry {
  let date: Date
  let lectura: Lectura

  static let ejemplo = Lectura(items: [
    Recordatorio(t: "Comprar pan", l: "Casa", col: "#FF9F0A", dia: nil, ini: (Date().timeIntervalSince1970 + 3600) * 1000),
    Recordatorio(t: "Llamar al dentista", l: "Recordatorios", col: "#0A84FF", dia: nil, ini: nil),
    Recordatorio(t: "Enviar el informe", l: "Trabajo", col: "#FF453A", dia: nil, ini: nil),
    Recordatorio(t: "Regar las plantas", l: "Casa", col: "#FF9F0A", dia: nil, ini: nil),
  ], total: 4, estado: .ok)
}

struct ConfigRecordatorios: WidgetConfigurationIntent {
  static var title: LocalizedStringResource = "Recordatorios"
  static var description = IntentDescription("Si no sale nada, pega aquí el enlace del widget que da la app.")

  @Parameter(title: "Enlace")
  var enlace: String?

  init() {}
}

struct Proveedor: AppIntentTimelineProvider {
  func placeholder(in context: Context) -> Entrada { Entrada(date: Date(), lectura: Entrada.ejemplo) }

  func snapshot(for configuration: ConfigRecordatorios, in context: Context) async -> Entrada {
    let l = await Almacen.leer(enlace: configuration.enlace)
    if context.isPreview && l.items.isEmpty { return placeholder(in: context) }
    return Entrada(date: Date(), lectura: l)
  }

  func timeline(for configuration: ConfigRecordatorios, in context: Context) async -> Timeline<Entrada> {
    let l = await Almacen.leer(enlace: configuration.enlace)
    let ahora = Date()
    let manana = Fechas.calendario.date(byAdding: .day, value: 1, to: Fechas.calendario.startOfDay(for: ahora)) ?? ahora
    // Se vuelve a pedir al servidor cada 30 minutos; a cada hora de un recordatorio cambia a "vencido".
    let hasta = min(manana, ahora.addingTimeInterval(30 * 60))
    var momentos = Set<Date>([ahora])
    for r in l.items { if let h = r.hora, h > ahora, h < hasta { momentos.insert(h) } }
    return Timeline(entries: momentos.sorted().map { Entrada(date: $0, lectura: l) }, policy: .after(hasta))
  }
}

// MARK: - Vistas

/// Círculo vacío del color de la lista, como en Recordatorios.
struct Circulo: View {
  let color: Color
  var tamano: CGFloat = 15
  var body: some View {
    Circle().strokeBorder(color, lineWidth: 1.5).frame(width: tamano, height: tamano)
  }
}

struct Fila: View {
  let r: Recordatorio
  let ahora: Date
  var detalle = true
  var tamano: CGFloat = 13

  var body: some View {
    HStack(alignment: .firstTextBaseline, spacing: 7) {
      Circulo(color: r.color, tamano: tamano + 2).alignmentGuide(.firstTextBaseline) { $0[.bottom] - 3 }
      VStack(alignment: .leading, spacing: 0) {
        Text(r.t).font(.system(size: tamano)).lineLimit(1)
        if detalle, let f = Fechas.texto(r, ahora: ahora) {
          Text(f).font(.system(size: tamano - 2))
            .foregroundStyle(Fechas.vencido(r, ahora: ahora) ? Color.red : Color.secondary)
            .lineLimit(1)
        }
      }
      Spacer(minLength: 0)
    }
  }
}

/// Icono de lista (círculo de color con viñetas) y número de pendientes.
struct Cabecera: View {
  let total: Int
  var grande = false

  var body: some View {
    HStack(alignment: .top) {
      ZStack {
        Circle().fill(Color.blue)
        Image(systemName: "list.bullet").font(.system(size: grande ? 14 : 13, weight: .bold)).foregroundStyle(.white)
      }
      .frame(width: grande ? 30 : 28, height: grande ? 30 : 28)
      Spacer()
      Text("\(total)").font(.system(size: grande ? 30 : 28, weight: .bold, design: .rounded)).monospacedDigit()
    }
  }
}

struct Titulo: View {
  var body: some View {
    Text("Recordatorios").font(.system(size: 15, weight: .bold)).foregroundStyle(Color.blue).lineLimit(1)
  }
}

struct Aviso: View {
  let estado: Lectura.Estado
  var body: some View {
    VStack(alignment: .leading, spacing: 2) {
      switch estado {
      case .sinDatos:
        Text("Abre Recordatorios una vez").font(.system(size: 12, weight: .medium))
      case .enlaceNoValido:
        Text("El enlace no vale").font(.system(size: 12, weight: .medium))
        Text("Crea otro en la app y pégalo en Editar widget.").font(.system(size: 10)).foregroundStyle(.secondary)
      case .sinConexion:
        Text("Sin conexión").font(.system(size: 12, weight: .medium))
      case .ok:
        EmptyView()
      }
    }
  }
}

struct VistaRecordatorios: View {
  let entrada: Entrada
  @Environment(\.widgetFamily) private var familia

  private var l: Lectura { entrada.lectura }
  private var ahora: Date { entrada.date }

  var body: some View {
    switch familia {
    case .accessoryInline:
      Text(l.items.first.map { "\(l.total) · \($0.t)" } ?? "Sin recordatorios")
    case .accessoryRectangular:
      VStack(alignment: .leading, spacing: 1) {
        Text("\(l.total) pendientes").font(.system(size: 12, weight: .semibold))
        ForEach(Array(l.items.prefix(2).enumerated()), id: \.offset) { _, r in
          Text(r.t).font(.system(size: 13)).lineLimit(1)
        }
      }
      .frame(maxWidth: .infinity, alignment: .leading)

    case .systemSmall:
      VStack(alignment: .leading, spacing: 6) {
        Cabecera(total: l.total)
        Titulo()
        if l.estado != .ok {
          Aviso(estado: l.estado)
        } else if l.items.isEmpty {
          Text("Todo hecho").font(.system(size: 12)).foregroundStyle(.secondary)
        } else {
          VStack(alignment: .leading, spacing: 5) {
            ForEach(Array(l.items.prefix(3).enumerated()), id: \.offset) { _, r in
              Fila(r: r, ahora: ahora, detalle: false, tamano: 12)
            }
          }
        }
        Spacer(minLength: 0)
      }

    case .systemMedium:
      HStack(alignment: .top, spacing: 14) {
        VStack(alignment: .leading, spacing: 6) {
          Cabecera(total: l.total)
          Spacer(minLength: 0)
          Titulo()
        }
        .frame(width: 96)
        if l.estado != .ok {
          Aviso(estado: l.estado).frame(maxWidth: .infinity, alignment: .leading)
        } else if l.items.isEmpty {
          Text("Todo hecho").font(.system(size: 13)).foregroundStyle(.secondary)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        } else {
          VStack(alignment: .leading, spacing: 7) {
            ForEach(Array(l.items.prefix(4).enumerated()), id: \.offset) { _, r in
              Fila(r: r, ahora: ahora, detalle: true, tamano: 13)
            }
            Spacer(minLength: 0)
          }
          .frame(maxWidth: .infinity, alignment: .leading)
        }
      }

    default:
      VStack(alignment: .leading, spacing: 8) {
        Cabecera(total: l.total, grande: true)
        Titulo()
        if l.estado != .ok {
          Aviso(estado: l.estado)
        } else if l.items.isEmpty {
          Text("Todo hecho").font(.system(size: 13)).foregroundStyle(.secondary)
        } else {
          VStack(alignment: .leading, spacing: 9) {
            ForEach(Array(l.items.prefix(8).enumerated()), id: \.offset) { _, r in
              Fila(r: r, ahora: ahora, detalle: true, tamano: 14)
            }
          }
          if l.total > 8 {
            Text("\(l.total - 8) más").font(.system(size: 12)).foregroundStyle(.secondary)
          }
        }
        Spacer(minLength: 0)
      }
    }
  }
}

struct Fondo: View {
  @Environment(\.colorScheme) private var esquema
  var body: some View { esquema == .dark ? Color.black : Color.white }
}

struct RecordatoriosWidget: Widget {
  var body: some WidgetConfiguration {
    AppIntentConfiguration(kind: "RecordatoriosLista", intent: ConfigRecordatorios.self, provider: Proveedor()) { entrada in
      VistaRecordatorios(entrada: entrada)
        .containerBackground(for: .widget) { Fondo() }
    }
    .configurationDisplayName("Recordatorios")
    .description("Lo que tienes pendiente, empezando por lo más urgente.")
    .supportedFamilies([.systemSmall, .systemMedium, .systemLarge, .accessoryRectangular, .accessoryInline])
  }
}

@main
struct RecordatoriosWidgets: WidgetBundle {
  var body: some Widget { RecordatoriosWidget() }
}
