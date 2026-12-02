import { Funnel } from "@/components/funnel/funnel";
import { DataSources, Designs, Faq, FinalCta, HeroPreview, HowItWorks, NoSalesCall, SampleReport } from "@/components/landing";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";

export default function HomePage() {
  return (
    <div id="top" className="max-md:pb-20">
      <Funnel
        preview={<HeroPreview />}
        header={<SiteHeader />}
        landing={
          <>
            <SampleReport />
            <NoSalesCall />
            <HowItWorks />
            <DataSources />
            <Designs />
            <Faq />
            <FinalCta />
          </>
        }
        footer={<SiteFooter />}
      />
    </div>
  );
}
