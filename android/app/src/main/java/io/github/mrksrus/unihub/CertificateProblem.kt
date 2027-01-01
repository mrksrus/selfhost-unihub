package io.github.mrksrus.unihub

import android.net.http.SslError
import java.util.Date

/** What the error screen says about a server certificate Android refuses. */
object CertificateProblem {
    fun words(error: SslError): Int = words(error::hasError, error.certificate.validNotBeforeDate, Date())

    fun words(has: (Int) -> Boolean, validFrom: Date?, now: Date): Int = when {
        // The WebView reports both ends of the validity as SSL_DATE_INVALID.
        has(SslError.SSL_NOTYETVALID) || has(SslError.SSL_DATE_INVALID) && validFrom?.after(now) == true -> R.string.certificate_not_yet_valid
        has(SslError.SSL_EXPIRED) || has(SslError.SSL_DATE_INVALID) -> R.string.certificate_expired
        has(SslError.SSL_IDMISMATCH) -> R.string.certificate_other_address
        else -> R.string.certificate_untrusted
    }
}
