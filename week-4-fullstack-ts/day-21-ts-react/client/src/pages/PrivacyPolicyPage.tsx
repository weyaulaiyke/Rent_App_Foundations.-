import { Link } from "react-router-dom";
import LegalLayout, { CONTACT_EMAIL } from "../components/LegalLayout";

export default function PrivacyPolicyPage() {
    return (
        <LegalLayout title="Privacy Policy">
            <p>
                REMOTE is a property management tool for landlords and property
                managers. This policy explains what information we collect, why we
                collect it, who can see it and what choices you have. It covers the
                REMOTE website and app.
            </p>

            <h2>Who is responsible for your information</h2>
            <p>
                For your account details, REMOTE is responsible. For the information
                you enter about your properties and renters, you decide what to
                record and why, and we process it on your behalf to run the service.
                You can reach us at <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
            </p>

            <h2>Information we collect</h2>
            <ul>
                <li>
                    <strong>Account details:</strong> your email address, your password
                    (stored only as a one-way hash, never as plain text), and the name
                    and type of your workspace.
                </li>
                <li>
                    <strong>Sign-in records:</strong> when you sign in, we record the
                    time and your browser type so you can see and end your active
                    sessions. Verification and password reset codes are stored as
                    hashes and expire within minutes.
                </li>
                <li>
                    <strong>Information you add:</strong> properties, units, renter
                    names and receipt email addresses, leases and rent amounts,
                    payment records, receipts and maintenance requests.
                </li>
                <li>
                    <strong>Payment confirmations:</strong> where a payment is
                    confirmed electronically, the amount, date, payment method and
                    the provider’s transaction reference.
                </li>
                <li>
                    <strong>Technical data:</strong> IP addresses and request details
                    in server logs, which we use to keep the service secure and to
                    limit abuse.
                </li>
            </ul>

            <h2>How we use it</h2>
            <ul>
                <li>To run your account and the features you use, such as tracking rent, arrears and receipts.</li>
                <li>To verify your email address and keep your account secure.</li>
                <li>To send messages the service needs to work: verification codes, password reset codes and rent receipts.</li>
                <li>To find and fix problems and to prevent misuse.</li>
                <li>To meet legal obligations.</li>
            </ul>
            <p>We do not sell personal information, and we do not use it for advertising.</p>

            <h2>Email</h2>
            <p>
                We send email through Google’s Gmail API from our own account. We use
                it only to send messages. We never read your inbox or access any
                Google account data of yours.
            </p>

            <h2>Who we share information with</h2>
            <ul>
                <li>
                    <strong>Service providers</strong> that help us run REMOTE: our
                    hosting and database provider, and Google for sending email.
                </li>
                <li>
                    <strong>Payment providers,</strong> where payment features are
                    used, so that payments can be confirmed.
                </li>
                <li>
                    <strong>Authorities,</strong> when the law requires it.
                </li>
            </ul>
            <p>
                Other users cannot see your workspace. Access is limited to the people
                who belong to it.
            </p>

            <h2>Payment links and receipts</h2>
            <p>
                A landlord can share a private link that lets a renter see their rent
                details and receipts without signing in. Anyone who has the link can
                open it, so share it only with the renter it is meant for.
            </p>

            <h2>Cookies</h2>
            <p>
                We use one essential cookie to keep you signed in. It is secure and
                cannot be read by scripts on the page, and it stops working when your
                session ends. We do not use advertising cookies.
            </p>

            <h2>How long we keep information</h2>
            <p>
                We keep your account and workspace data while your account is active.
                Archived renters stay in your archive until you delete them. Codes
                expire within minutes. If you ask us to delete your account, we delete
                or anonymise your information, except records we must keep for legal
                or accounting reasons.
            </p>

            <h2>Security</h2>
            <p>
                We hash passwords and codes, use encrypted connections, limit sign-in
                attempts, let you end sessions on any device, and restrict each
                workspace to its own members. No system is completely secure, so
                please choose a strong password and tell us straight away if you
                suspect someone else has used your account.
            </p>

            <h2>Where information is stored</h2>
            <p>
                Our servers are in the United States. By using REMOTE, you understand
                that your information is processed outside your own country, and we
                take steps to protect it when it moves.
            </p>

            <h2>Your rights</h2>
            <p>
                You can ask to see the information we hold about you, to correct it,
                to delete it, or to object to how we use it. Email us and we will
                respond within a reasonable time. If you are in Uganda, the Data
                Protection and Privacy Act, 2019 also gives you these rights, and you
                may complain to the Personal Data Protection Office if you are not
                satisfied with our answer.
            </p>

            <h2>If you are a renter</h2>
            <p>
                If your landlord uses REMOTE, they decide what information to record
                about you, and they are your first point of contact for questions
                about it. You can also write to us and we will help direct your
                request.
            </p>

            <h2>Children</h2>
            <p>REMOTE is for adults. We do not knowingly collect information from anyone under 18.</p>

            <h2>Changes to this policy</h2>
            <p>
                When we change this policy, we will update the date at the top. If a
                change is significant, we will also tell you by email or in the app.
            </p>

            <h2>Contact us</h2>
            <p>
                Questions about this policy or your information:{" "}
                <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>. Our{" "}
                <Link to="/terms">Terms of Service</Link> explain the rules for using
                REMOTE.
            </p>
        </LegalLayout>
    );
}