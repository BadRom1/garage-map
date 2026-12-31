package app.garagemap.localsocket

import android.content.Context
import android.net.ConnectivityManager
import android.net.LinkProperties
import android.net.Network
import android.net.NetworkCapabilities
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

/**
 * Des sockets TCP sur le Wi-Fi, et rien d'autre : le protocole et le chiffrement sont dans `src/sync`.
 * Rien n'est lu sans que JavaScript le demande : un émetteur trop bavard est freiné par TCP.
 */
class LocalSocketModule : Module() {
  private val lastId = AtomicInteger()

  /** Écoutes et connexions ouvertes. */
  private val open = ConcurrentHashMap<Int, Closeable>()

  override fun definition() = ModuleDefinition {
    Name("LocalSocket")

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

  @Suppress("DEPRECATION")
  private fun wifiNetworks(): List<Pair<Network, LinkProperties>> {
    val context = appContext.reactContext ?: throw Exceptions.ReactContextLost()
    val manager = context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
    return manager.allNetworks.mapNotNull { network ->
      val capabilities = manager.getNetworkCapabilities(network) ?: return@mapNotNull null
      // Un VPN porte aussi la marque du réseau qu'il emprunte.
      if (!capabilities.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) || capabilities.hasTransport(NetworkCapabilities.TRANSPORT_VPN)) return@mapNotNull null
      manager.getLinkProperties(network)?.let { network to it }
    }
  }
}
