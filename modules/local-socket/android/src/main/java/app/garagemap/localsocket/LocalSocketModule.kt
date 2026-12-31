package app.garagemap.localsocket

import android.content.Context
import android.net.ConnectivityManager
import android.net.LinkProperties
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.net.wifi.WifiManager
import android.os.Build
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.Closeable
import java.io.IOException
import java.net.Inet4Address
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicInteger

private const val READ_SIZE = 64 * 1024
private const val CONNECT_TIMEOUT_MS = 8_000
private const val BACKLOG = 16
private const val SERVICE_TYPE = "_garagemap._tcp"

private const val SERVICE_FOUND = "onServiceFound"
private const val SERVICE_LOST = "onServiceLost"
private const val DISCOVERY_FAILED = "onDiscoveryFailed"
private const val WIFI_CHANGE = "onWifiChange"

/**
 * Des sockets TCP sur le Wi-Fi et la découverte des appareils (DNS-SD), et rien d'autre : le protocole et le chiffrement sont dans `src/sync`.
 * Rien n'est lu sans que JavaScript le demande : un émetteur trop bavard est freiné par TCP.
 */
class LocalSocketModule : Module() {
  private val lastId = AtomicInteger()

  /** Écoutes, connexions, annonces et recherches en cours. */
  private val open = ConcurrentHashMap<Int, Closeable>()

  override fun definition() = ModuleDefinition {
    Name("LocalSocket")

    Events(SERVICE_FOUND, SERVICE_LOST, DISCOVERY_FAILED, WIFI_CHANGE)

    AsyncFunction("listen") Coroutine { ->
      withContext(Dispatchers.IO) { listen() }
    }

    AsyncFunction("accept") Coroutine { serverId: Int ->
      withContext(Dispatchers.IO) { accept(serverId) }
    }

    AsyncFunction("connect") Coroutine { host: String, port: Int ->
      withContext(Dispatchers.IO) { connect(host, port) }
    }

    AsyncFunction("read") Coroutine { id: Int ->
      withContext(Dispatchers.IO) { read(id) }
    }

    AsyncFunction("write") Coroutine { id: Int, bytes: ByteArray ->
      withContext(Dispatchers.IO) { socket(id).getOutputStream().write(bytes) }
    }

    Function("announce") { name: String, port: Int ->
      announce(name, port)
    }

    Function("browse") {
      browse()
    }

    Function("watchWifi") {
      watchWifi()
    }

    // Débloque aussi l'attente, la lecture ou l'écriture en cours, qui échoue alors.
    Function("close") { id: Int ->
      closeQuietly(open.remove(id))
    }

    OnDestroy {
      open.keys.toList().forEach { closeQuietly(open.remove(it)) }
    }
  }

  private fun listen(): Map<String, Any>? {
    val address = wifiNetworks().firstNotNullOfOrNull { (_, link) -> ipv4Of(link) } ?: return null
    // Sur l'adresse du Wi-Fi seulement : rien n'écoute sur le réseau mobile. Port 0 : le système en choisit un libre.
    val server = ServerSocket(0, BACKLOG, address)
    return mapOf("id" to register(server), "host" to address.hostAddress.orEmpty(), "port" to server.localPort)
  }

  private fun accept(serverId: Int): Map<String, Any>? {
    val server = open[serverId] as? ServerSocket ?: return null
    val socket = try {
      server.accept()
    } catch (error: IOException) {
      if (server.isClosed) return null
      throw error
    }
    socket.tcpNoDelay = true
    return mapOf("id" to register(socket), "from" to socket.inetAddress.hostAddress.orEmpty())
  }

  private fun connect(host: String, port: Int): Int {
    // `host` est toujours une adresse en chiffres, vérifiée côté JavaScript : aucune requête DNS.
    val address = InetAddress.getByName(host)
    val socket = Socket()
    try {
      // Un Wi-Fi sans Internet n'est pas le réseau par défaut d'Android : sans ce choix, la connexion partirait par le réseau mobile.
      val network = wifiNetworks().firstOrNull { (_, link) -> link.routes.any { !it.isDefaultRoute && it.matches(address) } }?.first
      try {
        network?.bindSocket(socket)
      } catch (error: IOException) {
        // Un VPN peut l'interdire : on tente la route normale.
      }
      socket.tcpNoDelay = true
      socket.connect(InetSocketAddress(address, port), CONNECT_TIMEOUT_MS)
    } catch (error: Exception) {
      closeQuietly(socket)
      throw error
    }
    return register(socket)
  }

  private fun read(id: Int): ByteArray? {
    val buffer = ByteArray(READ_SIZE)
    val count = socket(id).getInputStream().read(buffer)
    return if (count < 0) null else buffer.copyOf(count)
  }

  /** Seul le nom sert : il contient déjà l'adresse, chiffrée. Personne n'a donc besoin de « résoudre » ce service, ce qu'Android fait mal avant la version 14. */
  private fun announce(name: String, port: Int): Int {
    val id = lastId.incrementAndGet()
    val service = NsdServiceInfo()
    service.serviceName = name
    service.serviceType = SERVICE_TYPE
    service.port = port
    val listener = object : NsdManager.RegistrationListener {
      override fun onServiceRegistered(info: NsdServiceInfo) = Unit
      override fun onRegistrationFailed(info: NsdServiceInfo, errorCode: Int) = sendEvent(DISCOVERY_FAILED, mapOf("id" to id))
      override fun onServiceUnregistered(info: NsdServiceInfo) = Unit
      override fun onUnregistrationFailed(info: NsdServiceInfo, errorCode: Int) = Unit
    }
    open[id] = openDiscovery(
      { it.registerService(service, NsdManager.PROTOCOL_DNS_SD, listener) },
      { it.unregisterService(listener) }
    )
    return id
  }

  private fun browse(): Int {
    val id = lastId.incrementAndGet()
    val listener = object : NsdManager.DiscoveryListener {
      override fun onDiscoveryStarted(serviceType: String) = Unit
      override fun onStartDiscoveryFailed(serviceType: String, errorCode: Int) = sendEvent(DISCOVERY_FAILED, mapOf("id" to id))
      override fun onServiceFound(info: NsdServiceInfo) = sendEvent(SERVICE_FOUND, mapOf("id" to id, "name" to info.serviceName))
      override fun onServiceLost(info: NsdServiceInfo) = sendEvent(SERVICE_LOST, mapOf("id" to id, "name" to info.serviceName))
      override fun onDiscoveryStopped(serviceType: String) = Unit
      override fun onStopDiscoveryFailed(serviceType: String, errorCode: Int) = Unit
    }
    open[id] = openDiscovery(
      { it.discoverServices(SERVICE_TYPE, NsdManager.PROTOCOL_DNS_SD, listener) },
      { it.stopServiceDiscovery(listener) }
    )
    return id
  }

  private fun openDiscovery(start: (NsdManager) -> Unit, stop: (NsdManager) -> Unit): Closeable {
    val manager = context().getSystemService(Context.NSD_SERVICE) as NsdManager
    val lock = multicastLock()
    lock?.acquire()
    try {
      start(manager)
    } catch (error: Exception) {
      lock?.release()
      throw error
    }
    return Closeable {
      try {
        stop(manager)
      } catch (error: IllegalArgumentException) {
        // Android l'avait déjà refusée ou arrêtée.
      } finally {
        lock?.release()
      }
    }
  }

  /** Avant Android 14, le Wi-Fi ignore sans lui les messages adressés à tous. Ensuite, Android s'en charge pour l'appli au premier plan. */
  private fun multicastLock(): WifiManager.MulticastLock? {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) return null
    val wifi = context().applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager
    return wifi.createMulticastLock("garage-map")
  }

  /** Prévient quand l'adresse du Wi-Fi n'est plus celle qu'on vient de lire. */
  private fun watchWifi(): Int {
    val id = lastId.incrementAndGet()
    val manager = connectivity()
    val addresses = HashMap<Network, Inet4Address>()
    for ((network, link) in wifiNetworks()) ipv4Of(link)?.let { addresses[network] = it }
    val callback = object : ConnectivityManager.NetworkCallback() {
      private fun update(network: Network, address: Inet4Address?) {
        if (addresses[network] == address) return
        if (address == null) addresses.remove(network) else addresses[network] = address
        sendEvent(WIFI_CHANGE, mapOf("id" to id))
      }

      override fun onAvailable(network: Network) {
        // À partir d'Android 8, onLinkPropertiesChanged suit toujours.
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) update(network, manager.getLinkProperties(network)?.let { ipv4Of(it) })
      }

      override fun onLinkPropertiesChanged(network: Network, link: LinkProperties) = update(network, ipv4Of(link))
      override fun onLost(network: Network) = update(network, null)
    }
    manager.registerNetworkCallback(NetworkRequest.Builder().addTransportType(NetworkCapabilities.TRANSPORT_WIFI).build(), callback)
    open[id] = Closeable { manager.unregisterNetworkCallback(callback) }
    return id
  }

  private fun register(closeable: Closeable): Int = lastId.incrementAndGet().also { open[it] = closeable }

  private fun socket(id: Int): Socket = open[id] as? Socket ?: throw IOException("Connexion fermée")

  private fun closeQuietly(closeable: Closeable?) {
    try {
      closeable?.close()
    } catch (error: IOException) {
      // Déjà coupée.
    }
  }

  private fun ipv4Of(link: LinkProperties): Inet4Address? =
    link.linkAddresses.map { it.address }.filterIsInstance<Inet4Address>().firstOrNull { !it.isLoopbackAddress && !it.isLinkLocalAddress }

  private fun context(): Context = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  private fun connectivity() = context().getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager

  @Suppress("DEPRECATION")
  private fun wifiNetworks(): List<Pair<Network, LinkProperties>> {
    val manager = connectivity()
    return manager.allNetworks.mapNotNull { network ->
      val capabilities = manager.getNetworkCapabilities(network) ?: return@mapNotNull null
      // Un VPN porte aussi la marque du réseau qu'il emprunte.
      if (!capabilities.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) || capabilities.hasTransport(NetworkCapabilities.TRANSPORT_VPN)) return@mapNotNull null
      manager.getLinkProperties(network)?.let { network to it }
    }
  }
}
