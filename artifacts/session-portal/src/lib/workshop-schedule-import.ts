import type { SessionInput } from "@workspace/api-client-react";

type DeliveryType = NonNullable<SessionInput["deliveryType"]>;

function workshop(
  cityEn: string,
  cityAr: string,
  titleEn: string,
  titleAr: string,
  sessionDate: string,
  startTime: string | null,
  endTime: string | null,
  deliveryType: DeliveryType,
  venueEn: string | null = null,
  venueAr: string | null = null,
): SessionInput {
  return {
    titleEn,
    titleAr,
    descriptionEn: "",
    descriptionAr: "",
    sessionDate,
    startTime,
    endTime,
    cityEn,
    cityAr,
    deliveryType,
    venueEn,
    venueAr,
    recordingUrl: null,
    reminderEnabled: false,
  };
}

export const workshopScheduleImport: SessionInput[] = [
  workshop("Aleppo", "حلب", "CV and LinkedIn Development", "تطوير السيرة الذاتية وLinkedIn", "2026-11-15", "18:00", "20:00", "online"),
  workshop("Aleppo", "حلب", "Entrepreneurship", "ريادة الأعمال", "2026-11-17", "16:30", "18:00", "online"),
  workshop("Aleppo", "حلب", "Business Communication", "التواصل المهني", "2026-11-18", "18:00", "20:00", "online"),
  workshop("Aleppo", "حلب", "Interviewing Skills", "مهارات المقابلات", "2026-11-22", "18:00", "20:00", "online"),
  workshop("Aleppo", "حلب", "Mentorship Support", "دعم الإرشاد", "2026-12-10", "15:00", null, "in-person", "Gilgamesh Center", "مركز جلجامش"),
  workshop("Aleppo", "حلب", "Personal Branding", "الهوية المهنية", "2026-11-25", "18:00", "20:00", "online"),
  workshop("Aleppo", "حلب", "Financial literacy", "الثقافة المالية", "2026-11-29", "18:00", "20:00", "online"),
  workshop("Aleppo", "حلب", "Freelancing", "العمل الحر", "2026-12-02", "18:00", "20:00", "online"),

  workshop("Damascus", "دمشق", "CV and LinkedIn Development", "تطوير السيرة الذاتية وLinkedIn", "2026-11-15", "16:30", "18:00", "online"),
  workshop("Damascus", "دمشق", "Entrepreneurship", "ريادة الأعمال", "2026-11-17", "16:30", "18:00", "online"),
  workshop("Damascus", "دمشق", "Business Communication", "التواصل المهني", "2026-11-18", "16:30", "18:00", "online"),
  workshop("Damascus", "دمشق", "Interviewing Skills", "مهارات المقابلات", "2026-11-22", "16:30", "18:00", "online"),
  workshop("Damascus", "دمشق", "Mentorship Support", "دعم الإرشاد", "2026-12-09", null, null, "online"),
  workshop("Damascus", "دمشق", "Personal Branding", "الهوية المهنية", "2026-11-25", "16:30", "18:00", "online"),
  workshop("Damascus", "دمشق", "Financial literacy", "الثقافة المالية", "2026-11-29", "16:30", "18:00", "online"),
  workshop("Damascus", "دمشق", "Freelancing", "العمل الحر", "2026-12-02", "16:30", "18:00", "online"),

  workshop("Rural Damascus", "ريف دمشق", "CV and LinkedIn Development", "تطوير السيرة الذاتية وLinkedIn", "2026-11-16", "18:00", "20:00", "online"),
  workshop("Rural Damascus", "ريف دمشق", "Entrepreneurship", "ريادة الأعمال", "2026-11-17", "16:30", "18:00", "online"),
  workshop("Rural Damascus", "ريف دمشق", "Business Communication", "التواصل المهني", "2026-11-19", "18:00", "20:00", "online"),
  workshop("Rural Damascus", "ريف دمشق", "Interviewing Skills", "مهارات المقابلات", "2026-11-23", "18:30", "20:00", "online"),
  workshop("Rural Damascus", "ريف دمشق", "Mentorship Support", "دعم الإرشاد", "2026-12-06", "15:00", null, "online"),
  workshop("Rural Damascus", "ريف دمشق", "Personal Branding", "الهوية المهنية", "2026-11-26", "18:30", "20:00", "online"),
  workshop("Rural Damascus", "ريف دمشق", "Financial literacy", "الثقافة المالية", "2026-11-30", "18:30", "20:00", "online"),
  workshop("Rural Damascus", "ريف دمشق", "Freelancing", "العمل الحر", "2026-12-03", "18:30", "20:00", "online"),

  workshop("Homs", "حمص", "CV and LinkedIn Development", "تطوير السيرة الذاتية وLinkedIn", "2026-11-16", "16:30", "18:00", "online"),
  workshop("Homs", "حمص", "Entrepreneurship", "ريادة الأعمال", "2026-11-17", "16:30", "18:00", "online"),
  workshop("Homs", "حمص", "Business Communication", "التواصل المهني", "2026-11-19", "16:30", "18:00", "online"),
  workshop("Homs", "حمص", "Interviewing Skills", "مهارات المقابلات", "2026-11-23", "16:30", "18:00", "online"),
  workshop("Homs", "حمص", "Mentorship Support", "دعم الإرشاد", "2026-12-06", "15:00", null, "online"),
  workshop("Homs", "حمص", "Personal Branding", "الهوية المهنية", "2026-11-26", "16:30", "18:00", "online"),
  workshop("Homs", "حمص", "Financial literacy", "الثقافة المالية", "2026-11-30", "16:30", "18:00", "online"),
  workshop("Homs", "حمص", "Freelancing", "العمل الحر", "2026-12-03", "16:30", "18:00", "online"),
];
