package io.github.mrksrus.unihub

import android.net.http.SslError
import org.junit.Assert.assertEquals
import org.junit.Test
import java.util.Date

class CertificateProblemTest {
    private val now = Date(1_800_000_000_000)
    private val before = Date(now.time - 1000)
    private val after = Date(now.time + 1000)

    private fun words(error: Int, validFrom: Date? = before) = CertificateProblem.words({ it == error }, validFrom, now)

    @Test
    fun theErrorScreenNamesWhatIsWrongWithTheCertificate() {
        assertEquals(R.string.certificate_expired, words(SslError.SSL_DATE_INVALID))
        assertEquals(R.string.certificate_expired, words(SslError.SSL_DATE_INVALID, validFrom = null))
        assertEquals(R.string.certificate_expired, words(SslError.SSL_EXPIRED))
        assertEquals(R.string.certificate_not_yet_valid, words(SslError.SSL_DATE_INVALID, validFrom = after))
        assertEquals(R.string.certificate_not_yet_valid, words(SslError.SSL_NOTYETVALID))
        assertEquals(R.string.certificate_other_address, words(SslError.SSL_IDMISMATCH))
        assertEquals(R.string.certificate_untrusted, words(SslError.SSL_UNTRUSTED))
        assertEquals(R.string.certificate_untrusted, words(SslError.SSL_INVALID))
    }
}
