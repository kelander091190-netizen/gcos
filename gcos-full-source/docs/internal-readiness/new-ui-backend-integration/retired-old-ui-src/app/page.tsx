import { OfficialSiteReplica } from '../components/official-site-replica';

/**
 * GCOS official entry point — faithful replica of the approved static design.
 * The localized React marketing site remains available at /{locale}.
 */
export default function Home() {
  return <OfficialSiteReplica />;
}
