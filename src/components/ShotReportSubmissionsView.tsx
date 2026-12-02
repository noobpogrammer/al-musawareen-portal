import React, { useState } from 'react';
import { UserProfile, Assignment, ShotReport } from '../types';
import { translations, LanguageType } from '../utils/translations';
import { calculateStarRating } from '../utils/starRating';
import StarRatingDisplay from './StarRatingDisplay';
import StarOverrideModal from './StarOverrideModal';
import { FileText, Link as LinkIcon, Edit3, HardDrive, CheckCircle2 } from 'lucide-react';

interface ShotReportSubmissionsViewProps {
  submissions: ShotReport[];
  assignments: Assignment[];
  users: UserProfile[];
  lang: LanguageType;
  canStarOverride?: boolean;
  onGradeSubmission?: (id: string, grade: ShotReport['grade']) => void | Promise<void>;
  onSaveRatingOverride?: (reportId: string, goldStars: number, redStars: number, note: string, isOverride: boolean) => void;
}

export default function ShotReportSubmissionsView({
  submissions,
  assignments,
  users,
  lang,
  canStarOverride = true,
  onGradeSubmission,
  onSaveRatingOverride
}: ShotReportSubmissionsViewProps) {
  const t = translations[lang];
  const [overrideModalReport, setOverrideModalReport] = useState<ShotReport | null>(null);
  const [gradeDrafts, setGradeDrafts] = useState<Record<string, ShotReport['grade']>>({});
  const [savingGradeId, setSavingGradeId] = useState<string | null>(null);
  const [gradeError, setGradeError] = useState<{ id: string; message: string } | null>(null);

  return (
    <div className="editorial-card-dense p-6 sm:p-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#5C130F]/20 pb-3">
        <h2 className="font-serif text-2xl font-semibold text-[#5C130F]">
          {t.recentSubmissions}
        </h2>
        <span className="bg-[#BA8332] text-white text-xs font-sans font-semibold px-3 py-1 rounded-md self-start sm:self-auto">
          <span className="font-mono">{submissions.length}</span> Total Submissions
        </span>
      </div>

      {submissions.length === 0 ? (
        <div className="py-12 text-center text-[#3A1A14]/60">
          <FileText className="w-12 h-12 text-[#BA8332] mx-auto mb-3" />
          <p className="text-sm font-sans font-medium">
            {lang === 'en' ? 'No media submissions cataloged yet.' : 'لا توجد تسليمات مسجلة بعد.'}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {submissions.map((sub) => {
            const subUser = users.find(u => u.itsNumber === sub.itsNumber);
            const assignment = assignments.find(a => a.id === sub.assignmentId);
            const rating = calculateStarRating(sub, assignment, subUser);

            return (
              <div key={sub.id} data-report-id={sub.id} className="p-5 border border-[#5C130F]/20 rounded-xl flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4 hover:bg-[#BA8332]/10 transition-colors bg-white/40">
                <div className="space-y-1 flex-1">
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <span className="bg-[#5C130F] !text-white text-[10px] font-mono px-2 py-0.5 rounded-md font-bold">
                      {new Date(sub.timestamp).toLocaleString(lang === 'en' ? 'en-US' : 'ar-SA')}
                    </span>
                  </div>

                  <h4 className="font-serif text-lg font-semibold text-[#5C130F] mt-2">
                    {sub.assignmentTitle}
                  </h4>

                  <p className="text-xs text-[#3A1A14]/80 font-sans">
                    {lang === 'en' ? 'Submitted by' : 'مرسل من قبل'}: <strong className="text-[#5C130F]">{subUser?.fullName || sub.userName}</strong> (ITS: <span className="font-mono">{sub.itsNumber}</span>)
                  </p>

                  {sub.notes && (
                    <p className="text-xs text-[#3A1A14]/85 bg-white/60 p-2.5 rounded-md border border-[#5C130F]/20 inline-block mt-2 font-sans">
                      {sub.notes}
                    </p>
                  )}

                  <div className="pt-2">
                    {sub.submissionMethod === 'physical_card' ? (
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-[#BA8332]/15 text-[#5C130F] text-xs font-sans font-semibold rounded-md border border-[#BA8332]/30">
                          <HardDrive className="w-3.5 h-3.5 text-[#BA8332]" />
                          <span>{lang === 'en' ? 'Submission Method: Physical Card' : 'طريقة التسليم: كارت فعلي'}</span>
                        </span>
                        <span className="inline-flex items-center gap-1 px-2 py-1 bg-emerald-100 text-emerald-800 text-xs font-sans font-semibold rounded-md border border-emerald-300">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700" />
                          <span>{lang === 'en' ? 'Status: Card Copied' : 'الحالة: تم نسخ الكارت'}</span>
                        </span>
                      </div>
                    ) : (
                      sub.driveLink ? (
                        <a
                          href={sub.driveLink}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 text-xs text-[#5C130F] font-sans font-semibold hover:underline"
                        >
                          <LinkIcon className="w-3.5 h-3.5" />
                          <span>{lang === 'en' ? 'Open Google Drive Folder' : 'فتح مجلد Google Drive'}</span>
                        </a>
                      ) : null
                    )}
                  </div>
                </div>

                {/* Automated Star Rating & Star Override Control Box (capped width ~300px, vertically stacked) */}
                <div className="w-full lg:w-[300px] shrink-0 flex flex-col justify-between gap-3 bg-[#FAF4E8]/90 p-4 rounded-xl border border-[#5C130F]/20 shadow-xs">
                  <StarRatingDisplay rating={rating} showSubtext={true} size="md" />
                  {onGradeSubmission && (
                    <div className="space-y-2">
                      <label htmlFor={`grade-${sub.id}`} className="block text-xs font-semibold text-[#5C130F]">
                        {lang === 'en' ? 'Review grade' : 'درجة المراجعة'}
                      </label>
                      <select
                        id={`grade-${sub.id}`}
                        value={gradeDrafts[sub.id] ?? sub.grade}
                        disabled={savingGradeId !== null}
                        onChange={event => {
                          setGradeDrafts(prev => ({ ...prev, [sub.id]: event.target.value as ShotReport['grade'] }));
                          setGradeError(null);
                        }}
                        className="w-full rounded-md border border-[#5C130F]/30 p-2 text-xs"
                      >
                        <option value="Pending">Pending</option>
                        <option value="A-Excellent">A — Excellent</option>
                        <option value="B-Good">B — Good</option>
                        <option value="C-Late-Incomplete">C — Late / Incomplete</option>
                      </select>
                      <button
                        type="button"
                        disabled={savingGradeId !== null || (gradeDrafts[sub.id] ?? sub.grade) === sub.grade}
                        className="w-full rounded-md bg-[#5C130F] px-3 py-2 text-xs text-white disabled:opacity-50"
                        onClick={async () => {
                          setSavingGradeId(sub.id);
                          setGradeError(null);
                          try {
                            await onGradeSubmission(sub.id, gradeDrafts[sub.id] ?? sub.grade);
                            setGradeDrafts(prev => {
                              const next = { ...prev };
                              delete next[sub.id];
                              return next;
                            });
                          } catch (error) {
                            setGradeError({ id: sub.id, message: error instanceof Error ? error.message : 'Unable to save grade.' });
                          } finally {
                            setSavingGradeId(null);
                          }
                        }}
                      >{savingGradeId === sub.id ? (lang === 'en' ? 'Saving…' : 'جارٍ الحفظ…') : (lang === 'en' ? 'Save Grade' : 'حفظ الدرجة')}</button>
                      {gradeError?.id === sub.id && <p role="alert" className="text-xs text-red-700">{gradeError.message}</p>}
                    </div>
                  )}

                  {canStarOverride && (
                    <button
                      type="button"
                      onClick={() => setOverrideModalReport(sub)}
                      className="w-full mt-1 px-3.5 py-2 bg-[#5C130F] hover:bg-[#3A1A14] active:bg-[#3A1A14] !text-[#F3E6D0] text-xs font-sans font-semibold rounded-md transition-colors flex items-center justify-center gap-1.5 shadow-xs cursor-pointer group"
                      title="Override Star Rating"
                    >
                      <Edit3 className="w-3.5 h-3.5 !text-[#F3E6D0]" />
                      <span className="!text-[#F3E6D0]">Override Rating</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Override Star Rating Modal */}
      {overrideModalReport && (
        <StarOverrideModal
          isOpen={Boolean(overrideModalReport)}
          report={overrideModalReport}
          assignment={assignments.find(a => a.id === overrideModalReport.assignmentId)}
          user={users.find(u => u.itsNumber === overrideModalReport.itsNumber)}
          onClose={() => setOverrideModalReport(null)}
          onSaveOverride={(reportId, goldStars, redStars, note, isOverride) => {
            if (onSaveRatingOverride) {
              onSaveRatingOverride(reportId, goldStars, redStars, note, isOverride);
            }
            setOverrideModalReport(null);
          }}
        />
      )}
    </div>
  );
}
