import { Link } from "react-router-dom";
import LegalLayout, { CONTACT_EMAIL } from "../components/LegalLayout";

export default function TermsOfServicePage() {
    return (
        <LegalLayout title="Terms of Service">
            <p>
                These terms are the agreement between you and REMOTE. By creating an
                account or using the service, you agree to them. If you use REMOTE for
                a company or team, you confirm that you have the authority to accept
                these terms on its behalf.
            </p>

            <h2>What REMOTE is</h2>
            <p>
                REMOTE is software that helps landlords and property managers keep
                track of properties, units, renters, leases, rent, receipts and
                maintenance. The figures and records it produces are tools to help you
                manage your business. They are not accounting, tax or legal advice.
                REMOTE is a record-keeping tool, not a bank.
            </p>

            <h2>Your account</h2>
            <ul>
                <li>You must be at least 18 years old.</li>
                <li>You must give accurate information and verify your email address.</li>
                <li>Keep your password private. You are responsible for everything done through your account.</li>
                <li>
                    Tell us at <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>{" "}
                    if you think someone else has used your account.
                </li>
            </ul>

            <h2>Your data and your renters</h2>
            <p>
                You own the information you put into REMOTE. You give us permission to
                store and process it so that we can run the service for you.
            </p>
            <p>
                You are responsible for what you enter about renters. You confirm that
                you have the right to record their details and to send receipts to the
                email addresses you provide, and that you will follow the data
                protection and landlord and tenant laws that apply to you.
            </p>

            <h2>Payments and receipts</h2>
            <p>
                Where payments are confirmed electronically, REMOTE records the
                confirmation sent by the payment provider. Provider terms and fees
                apply, and we are not a party to those arrangements. Receipts and
                balances are records of what has been entered or confirmed. Please
                check them, because we are not responsible for disputes between you
                and your renters.
            </p>

            <h2>Acceptable use</h2>
            <p>You agree not to:</p>
            <ul>
                <li>use REMOTE for anything unlawful or to deceive anyone;</li>
                <li>try to access another workspace, another person’s data or our systems without permission;</li>
                <li>probe, overload or attack the service, or use automated tools to abuse it;</li>
                <li>use receipt or verification emails to send spam or unrelated messages;</li>
                <li>resell or copy the service.</li>
            </ul>

            <h2>Availability and changes</h2>
            <p>
                REMOTE is under active development. Features may change, and the
                service may be paused for maintenance or interrupted. We work to keep
                it running, but we cannot promise it will always be available or free
                of errors. If we introduce paid plans, we will tell you before any
                charge applies.
            </p>

            <h2>Ending your use</h2>
            <p>
                You can stop using REMOTE at any time and ask us to delete your
                account. You can also ask us for a copy of your data. We may suspend or
                close an account that breaks these terms or puts others at risk, and
                we will explain why where we can.
            </p>

            <h2>Our responsibility</h2>
            <p>
                The service is provided “as is”. To the extent the law allows, we are
                not liable for indirect or consequential losses, such as lost rent or
                lost profit, and our total liability for any claim is limited to the
                amount you paid us in the 12 months before the claim. Nothing in these
                terms limits any right or liability that the law does not allow us to
                limit.
            </p>

            <h2>Governing law</h2>
            <p>
                These terms are governed by the laws of Uganda, and the courts of
                Uganda can hear any dispute about them.
            </p>

            <h2>Changes to these terms</h2>
            <p>
                We may update these terms. We will change the date at the top and, for
                significant changes, tell you by email or in the app. If you keep using
                REMOTE after a change, you accept the new terms.
            </p>

            <h2>Contact us</h2>
            <p>
                Questions about these terms:{" "}
                <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>. Our{" "}
                <Link to="/privacy">Privacy Policy</Link> explains how we handle your
                information.
            </p>
        </LegalLayout>
    );
}