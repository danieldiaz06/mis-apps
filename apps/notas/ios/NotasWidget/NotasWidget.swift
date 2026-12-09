import AppIntents
import CryptoKit
import SwiftUI
import UIKit
import WidgetKit

// Widget de la app Notas, con el aspecto del widget Notas de Apple:
// - pequeño: la última nota (carpeta en amarillo, título, texto y hora);
// - mediano: cuatro notas en tarjetas;
// - grande: lista de notas con su texto.
// Los datos salen del servidor (…/asistente/<clave>/widget?tipo=notas), de la carpeta
// compartida con la app (notas.json) o de la última copia guardada.

// MARK: - Datos

struct Nota: Decodable, Hashable {
  let id: String?
  let t: String        // título
  let p: String        // texto, sin formato
  let f: String        // carpeta
  let act: Double      // última modificación (ms UTC)
  let fij: Bool?

  var fecha: Date { Date(timeIntervalSince1970: act / 1000) }
  var fijada: Bool { fij ?? false }
}

private struct Archivo: Decodable {
  let n: Int?
  let items: [Nota]
}

struct Lectura {
  enum Estado { case ok, sinDatos, enlaceNoValido, sinConexion }
  let items: [Nota]
  let total: Int
  let estado: Estado
}

enum Almacen {
  static let grupoPorDefecto = "group.com.misapps.notas"
  static let archivo = "notas.json"
  static let tipo = "notas"

  static var grupo: String {
    if let url = Bundle.main.url(forResource: "embedded", withExtension: "mobileprovision"),
       let datos = try? Data(contentsOf: url),
       let texto = String(data: datos, encoding: .isoLatin1),
       let a = texto.range(of: "<?xml"), let b = texto.range(of: "</plist>"),
       let plist = try? PropertyListSerialization.propertyList(
         from: Data(texto[a.lowerBound..<b.upperBound].utf8), format: nil) as? [String: Any],
       let ent = plist["Entitlements"] as? [String: Any],
       let grupos = ent["com.apple.security.application-groups"] as? [String],
       let g = grupos.first(where: { $0.contains("notas") }) ?? grupos.first {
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
    return c
  }()

  private static func formato(_ f: String) -> DateFormatter {
    let d = DateFormatter()
    d.locale = Locale(identifier: "es_ES")
    d.timeZone = zona
    d.dateFormat = f
    return d
  }

  static let hora = formato("H:mm")
  static let corta = formato("d/M/yy")
  static let diaSemana = formato("EEEE")

  /// Como en Notas: la hora si es de hoy, "Ayer", el día de la semana o la fecha.
  static func texto(_ d: Date, ahora: Date) -> String {
    let dias = calendario.dateComponents([.day], from: calendario.startOfDay(for: d), to: calendario.startOfDay(for: ahora)).day ?? 0
    switch dias {
    case ...0: return hora.string(from: d)
    case 1: return "Ayer"
    case 2...6: return diaSemana.string(from: d)
    default: return corta.string(from: d)
    }
  }
}

/// El amarillo de Notas.
let amarillo = Color(red: 0.89, green: 0.66, blue: 0.0)

// MARK: - Línea de tiempo

struct Entrada: TimelineEntry {
  let date: Date
  let lectura: Lectura

  static let ejemplo: Lectura = {
    let ahora = Date().timeIntervalSince1970 * 1000
    return Lectura(items: [
      Nota(id: nil, t: "Lista de la compra", p: "Leche, pan, huevos y fruta", f: "Notas", act: ahora - 600_000, fij: true),
      Nota(id: nil, t: "Ideas de regalo", p: "Libro de cocina, auriculares", f: "Notas", act: ahora - 90_000_000, fij: false),
      Nota(id: nil, t: "Apuntes de la reunión", p: "Revisar el presupuesto", f: "Trabajo", act: ahora - 200_000_000, fij: false),
      Nota(id: nil, t: "Viaje", p: "Reservar hotel y tren", f: "Notas", act: ahora - 400_000_000, fij: false),
    ], total: 4, estado: .ok)
  }()
}

struct ConfigNotas: WidgetConfigurationIntent {
  static var title: LocalizedStringResource = "Notas"
  static var description = IntentDescription("Si no sale nada, pega aquí el enlace del widget que da la app.")

  @Parameter(title: "Enlace")
  var enlace: String?

  init() {}
}

struct Proveedor: AppIntentTimelineProvider {
  func placeholder(in context: Context) -> Entrada { Entrada(date: Date(), lectura: Entrada.ejemplo) }

  func snapshot(for configuration: ConfigNotas, in context: Context) async -> Entrada {
    let l = await Almacen.leer(enlace: configuration.enlace)
    if context.isPreview && l.items.isEmpty { return placeholder(in: context) }
    return Entrada(date: Date(), lectura: l)
  }

  func timeline(for configuration: ConfigNotas, in context: Context) async -> Timeline<Entrada> {
    let l = await Almacen.leer(enlace: configuration.enlace)
    // Cada 30 minutos (la app también avisa al widget cuando cambias algo).
    return Timeline(entries: [Entrada(date: Date(), lectura: l)], policy: .after(Date().addingTimeInterval(30 * 60)))
  }
}

// MARK: - Vistas

struct CabeceraCarpeta: View {
  let texto: String
  var total: Int? = nil

  var body: some View {
    HStack(spacing: 5) {
      Image(systemName: "folder").font(.system(size: 13, weight: .semibold))
      Text(texto).font(.system(size: 14, weight: .semibold)).lineLimit(1)
      Spacer(minLength: 0)
      if let total { Text("\(total)").font(.system(size: 14, weight: .semibold)).monospacedDigit() }
    }
    .foregroundStyle(amarillo)
  }
}

/// Tarjeta de una nota (mediano), sobre gris claro como en Notas.
struct Tarjeta: View {
  let n: Nota
  let ahora: Date
  @Environment(\.colorScheme) private var esquema

  var body: some View {
    VStack(alignment: .leading, spacing: 2) {
      HStack(spacing: 3) {
        if n.fijada { Image(systemName: "pin.fill").font(.system(size: 9)).foregroundStyle(amarillo) }
        Text(n.t).font(.system(size: 13, weight: .semibold)).lineLimit(1)
      }
      Text(Fechas.texto(n.fecha, ahora: ahora)).font(.system(size: 11)).foregroundStyle(.secondary).lineLimit(1)
    }
    .padding(.horizontal, 9)
    .padding(.vertical, 7)
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    .background(RoundedRectangle(cornerRadius: 10).fill(esquema == .dark ? Color(white: 0.16) : Color(white: 0.95)))
  }
}

struct Aviso: View {
  let estado: Lectura.Estado
  var body: some View {
    VStack(alignment: .leading, spacing: 2) {
      switch estado {
      case .sinDatos:
        Text("Abre Notas una vez").font(.system(size: 12, weight: .medium))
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

struct VistaNotas: View {
  let entrada: Entrada
  @Environment(\.widgetFamily) private var familia

  private var l: Lectura { entrada.lectura }
  private var ahora: Date { entrada.date }

  var body: some View {
    switch familia {
    case .accessoryInline:
      Text(l.items.first?.t ?? "Sin notas")
    case .accessoryRectangular:
      VStack(alignment: .leading, spacing: 1) {
        if let n = l.items.first {
          Text(n.t).font(.system(size: 13, weight: .semibold)).lineLimit(1)
          Text(n.p.isEmpty ? "Sin más texto" : n.p).font(.system(size: 12)).lineLimit(2)
        } else {
          Text("Notas").font(.system(size: 13, weight: .semibold))
          Text("Sin notas").font(.system(size: 12))
        }
      }
      .frame(maxWidth: .infinity, alignment: .leading)

    case .systemSmall:
      VStack(alignment: .leading, spacing: 4) {
        if let n = l.items.first, l.estado == .ok {
          CabeceraCarpeta(texto: n.f)
          Text(n.t).font(.system(size: 15, weight: .bold)).lineLimit(2).padding(.top, 2)
          Text(n.p).font(.system(size: 13)).foregroundStyle(.secondary).lineLimit(4)
          Spacer(minLength: 0)
          Text(Fechas.texto(n.fecha, ahora: ahora)).font(.system(size: 11)).foregroundStyle(.secondary)
        } else {
          CabeceraCarpeta(texto: "Notas")
          if l.estado != .ok { Aviso(estado: l.estado) } else {
            Text("Sin notas").font(.system(size: 13)).foregroundStyle(.secondary)
          }
          Spacer(minLength: 0)
        }
      }
      .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)

    case .systemMedium:
      VStack(alignment: .leading, spacing: 8) {
        CabeceraCarpeta(texto: "Notas", total: l.estado == .ok ? l.total : nil)
        if l.estado != .ok {
          Aviso(estado: l.estado)
          Spacer(minLength: 0)
        } else if l.items.isEmpty {
          Text("Sin notas").font(.system(size: 13)).foregroundStyle(.secondary)
          Spacer(minLength: 0)
        } else {
          let notas = Array(l.items.prefix(4))
          Grid(horizontalSpacing: 8, verticalSpacing: 8) {
            ForEach(0..<2, id: \.self) { fila in
              GridRow {
                ForEach(0..<2, id: \.self) { col in
                  let i = fila * 2 + col
                  if i < notas.count { Tarjeta(n: notas[i], ahora: ahora) } else { Color.clear }
                }
              }
            }
          }
        }
      }

    default:
      VStack(alignment: .leading, spacing: 0) {
        CabeceraCarpeta(texto: "Notas", total: l.estado == .ok ? l.total : nil).padding(.bottom, 8)
        if l.estado != .ok {
          Aviso(estado: l.estado)
        } else if l.items.isEmpty {
          Text("Sin notas").font(.system(size: 13)).foregroundStyle(.secondary)
        } else {
          let notas = Array(l.items.prefix(5))
          ForEach(Array(notas.enumerated()), id: \.offset) { i, n in
            VStack(alignment: .leading, spacing: 2) {
              HStack(spacing: 3) {
                if n.fijada { Image(systemName: "pin.fill").font(.system(size: 10)).foregroundStyle(amarillo) }
                Text(n.t).font(.system(size: 14, weight: .semibold)).lineLimit(1)
              }
              HStack(spacing: 6) {
                Text(Fechas.texto(n.fecha, ahora: ahora)).foregroundStyle(.primary.opacity(0.8))
                Text(n.p.isEmpty ? "Sin más texto" : n.p).foregroundStyle(.secondary).lineLimit(1)
              }
              .font(.system(size: 12))
            }
            .padding(.vertical, 6)
            if i < notas.count - 1 { Divider() }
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

struct NotasWidget: Widget {
  var body: some WidgetConfiguration {
    AppIntentConfiguration(kind: "NotasRecientes", intent: ConfigNotas.self, provider: Proveedor()) { entrada in
      VistaNotas(entrada: entrada)
        .containerBackground(for: .widget) { Fondo() }
    }
    .configurationDisplayName("Notas")
    .description("Tus notas más recientes (las fijadas primero).")
    .supportedFamilies([.systemSmall, .systemMedium, .systemLarge, .accessoryRectangular, .accessoryInline])
  }
}

@main
struct NotasWidgets: WidgetBundle {
  var body: some Widget { NotasWidget() }
}
