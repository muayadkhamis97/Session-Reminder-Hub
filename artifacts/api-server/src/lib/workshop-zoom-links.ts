// Imported from the supplied workshop schedule. Server-only: do not import into
// frontend code, where it would expose other governorates' meeting links.
const schedule: Array<[string, string, string, string]> = [
  ["Aleppo","CV and LinkedIn Development","2026-11-15","https://us02web.zoom.us/j/85122228326?pwd=YprrROIaltKRVboRjkgWRirrRfA3zp.1&jst=2"],
  ["Aleppo","Entrepreneurship","2026-11-17","https://us02web.zoom.us/j/81506449032?pwd=x6PexfMAxKY8ZYJsfUqlap9FcfQOh4.1&jst=2"],
  ["Aleppo","Business Communication","2026-11-18","https://us02web.zoom.us/j/81637719916?pwd=gtdtmNLB4ZWsCExnw6soTh0WRIS99p.1&jst=2"],
  ["Aleppo","Interviewing Skills","2026-11-22","https://us02web.zoom.us/j/84204647761?pwd=5sZUaiM3kjHzZnIGvqoKHGrYr2iMbp.1&jst=2"],
  ["Aleppo","Personal Branding","2026-11-25","https://us02web.zoom.us/j/84204647761?pwd=5sZUaiM3kjHzZnIGvqoKHGrYr2iMbp.1&jst=2"],
  ["Aleppo","Financial literacy","2026-11-29","https://us02web.zoom.us/j/81323084692?pwd=ozIoq7rmSG4l4ALSlCp48ZLMurvHv6.1&jst=2"],
  ["Aleppo","Freelancing","2026-12-02","https://us02web.zoom.us/j/88492088624?pwd=M49rKRVOjyPCUdKujbFOy8L9d3b8o5.1&jst=2"],
  ["Damascus","CV and LinkedIn Development","2026-11-15","https://us02web.zoom.us/j/83716756364?pwd=vaVUCidhQCHBwy5xCSfpM0OnERAn9N.1&jst=2"],
  ["Damascus","Entrepreneurship","2026-11-17","https://us02web.zoom.us/j/81506449032?pwd=x6PexfMAxKY8ZYJsfUqlap9FcfQOh4.1&jst=2"],
  ["Damascus","Business Communication","2026-11-18","https://us02web.zoom.us/j/85221199645?pwd=T6hqTellb5ziH92AH3KkPmy9Hb3Lno.1&jst=2"],
  ["Damascus","Interviewing Skills","2026-11-22","https://us02web.zoom.us/j/88584923466?pwd=P8Zbh6sAHeBQrNoLPC5nnWDB3mNPjR.1&jst=2"],
  ["Damascus","Personal Branding","2026-11-25","https://us02web.zoom.us/j/85314624177?pwd=sEZ8A0aBHXZSzaRLb4Ptrpc5LaaijY.1&jst=2"],
  ["Damascus","Financial literacy","2026-11-29","https://us02web.zoom.us/j/83924022585?pwd=GTnAVAfVjBEitW4bagRZCkAVgCZRy3.1&jst=2"],
  ["Damascus","Freelancing","2026-12-02","https://us02web.zoom.us/j/84745793437?pwd=kEf4sa9Xu8aVCGGu3TZ15VPvuaY811.1&jst=2"],
  ["Rural Damascus","CV and LinkedIn Development","2026-11-16","https://us02web.zoom.us/j/85700676658?pwd=b625bxyoYKZhTB5ZktTbJEEOkCJAad.1&jst=2"],
  ["Rural Damascus","Entrepreneurship","2026-11-17","https://us02web.zoom.us/j/81506449032?pwd=x6PexfMAxKY8ZYJsfUqlap9FcfQOh4.1&jst=2"],
  ["Rural Damascus","Business Communication","2026-11-19","https://us02web.zoom.us/j/88201258153?pwd=mLbLywvpQE7a1lTmwyDc98E9z7xw29.1&jst=2"],
  ["Rural Damascus","Interviewing Skills","2026-11-23","https://us02web.zoom.us/j/84797547550?pwd=2krvHX9nO0gJaabU9FlOuHQK0HqgH3.1&jst=2"],
  ["Rural Damascus","Mentorship Support","2026-12-06","https://us02web.zoom.us/j/87884859890?pwd=SIUGijSDTSDUZ9x5M0M5bUumR89JUg.1&jst=2"],
  ["Rural Damascus","Personal Branding","2026-11-26","https://us02web.zoom.us/j/84518682076?pwd=GNsWP7cgft7PWhbZIG4E5surE93OUL.1&jst=2"],
  ["Rural Damascus","Financial literacy","2026-11-30","https://us02web.zoom.us/j/89042916743?pwd=naprityPDW3UHdnVVIVLoK1snMXgNn.1&jst=2"],
  ["Rural Damascus","Freelancing","2026-12-03","https://us02web.zoom.us/j/87649994371?pwd=OHOVurVCYC4gZQQ6axbwwzHqV68FXm.1&jst=2"],
  ["Homs","CV and LinkedIn Development","2026-11-16","https://us02web.zoom.us/j/82264721705?pwd=Gqf73ILRTc2Zj1y2PpeLJA2UBakKWq.1&jst=2"],
  ["Homs","Entrepreneurship","2026-11-17","https://us02web.zoom.us/j/81506449032?pwd=x6PexfMAxKY8ZYJsfUqlap9FcfQOh4.1&jst=2"],
  ["Homs","Business Communication","2026-11-19","https://us02web.zoom.us/j/87028309105?pwd=l1kvTbME1EuJwol1PCaWR1aLj1egAP.1&jst=2"],
  ["Homs","Interviewing Skills","2026-11-23","https://us02web.zoom.us/j/88434471798?pwd=88c9qPzsGXbZCUXhrPZMIhT5Xn4L3j.1&jst=2"],
  ["Homs","Mentorship Support","2026-12-06","https://us02web.zoom.us/j/87884859890?pwd=SIUGijSDTSDUZ9x5M0M5bUumR89JUg.1&jst=2"],
  ["Homs","Personal Branding","2026-11-26","https://us02web.zoom.us/j/88265396752?pwd=TcaDcPEabaPjU80db3tPMdszhEFIfS.1&jst=2"],
  ["Homs","Financial literacy","2026-11-30","https://us02web.zoom.us/j/85985531789?pwd=wF4BkZzEt54Ua85FC9D9BdMa50ZGij.1&jst=2"],
  ["Homs","Freelancing","2026-12-03","https://us02web.zoom.us/j/81105695764?pwd=JmOGcvjYgCPc7SRUzXAdXKRr3Ra6Os.1&jst=2"],
];

export function findWorkshopZoomLink(session: {
  cityEn: string | null; titleEn: string; sessionDate: string | null;
}): string | null {
  const normalize = (value: string | null) => value?.trim().toLowerCase();
  // Admin approved matching by governorate + workshop when dates differ.
  // Dates are retained above only as source provenance, not changed on import.
  const matches = schedule.filter(([city, title]) =>
    normalize(city) === normalize(session.cityEn) &&
    normalize(title) === normalize(session.titleEn));
  return matches.length === 1 ? matches[0][3] : null;
}
