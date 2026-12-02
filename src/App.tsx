import React, { useState, useEffect, useRef } from 'react';
import { UserProfile, Assignment, ShotReport, SharafEventDef, SharafAllocation, MiqaatDef, Zone, Topic, AssignmentNotification, HRPermissions, UserRole, DataDumpRecord, getUserRoles, hasRole, DEFAULT_HR_PERMISSIONS, MiqaatRequest } from './types';
import { LanguageType } from './utils/translations';
import { 
  mapAssignmentFromDb, 
  mapAssignmentToDb, 
  mapNotificationFromDb, 
  mapMiqaatRequestFromDb, 
  mapMiqaatRequestToDb 
} from './utils/assignmentHelpers';
import {
  mapSharafAllocationFromDb,
  mapSharafAllocationToDb,
  mapSharafEventFromDb,
  mapMiqaatFromDb,
  mapZoneFromDb,
  mapTopicFromDb
} from './utils/operationalHelpers';

import { Clock, ShieldAlert } from 'lucide-react';
import Logo from './components/Logo';
import Navbar from './components/Navbar';
import PublicPortal from './components/PublicPortal';
import LoginPortal from './components/LoginPortal';
import RegistrationPortal from './components/RegistrationPortal';
import MemberProfilePage from './components/MemberProfilePage';
import ForgotPasswordPortal from './components/ForgotPasswordPortal';
import ResetPasswordPortal from './components/ResetPasswordPortal';
import AdminDashboard from './components/AdminDashboard';
import SubmissionPortal from './components/SubmissionPortal';
import SharafPortal from './components/SharafPortal';
import { supabase } from './utils/supabaseClient';
import { cleanAuthUrlParams, detectAuthActionFromUrl } from './utils/authHelpers';
import { uploadRegistrationPhoto } from './utils/profilePhotos';
import { mapMemberDetails, memberDetailsColumns, type MemberDetailsUpdate } from './utils/memberProfile';
import { readSafarModeStatus, type SafarModeStatus } from './utils/safarMode';

export default function App() {
  // 1. Core State Hooks
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(() => {
    const saved = localStorage.getItem('al_musawareen_session');
    if (!saved) return null;
    try {
      return JSON.parse(saved) as UserProfile;
    } catch {
      return null;
    }
  });

  const [users, setUsers] = useState<UserProfile[]>([]);
  const [authInitialized, setAuthInitialized] = useState(false);
  const [profileReady, setProfileReady] = useState(false);
  const [canRecoverEmail, setCanRecoverEmail] = useState(false);
  const [profileEditorUserId, setProfileEditorUserId] = useState<string | null>(null);
  const [authenticatedUserId, setAuthenticatedUserId] = useState<string | null>(null);
  const authUserIdRef = useRef<string | null>(null);
  const membersOwnerIdRef = useRef<string | null>(null);
  const [membersLoadState, setMembersLoadState] = useState<'idle' | 'loading' | 'loaded' | 'error'>('idle');
  const [membersLoadError, setMembersLoadError] = useState('');
  const [membersRetry, setMembersRetry] = useState(0);

  // Supabase-backed assignments (authoritative DB source)
  const [assignments, setAssignments] = useState<Assignment[]>([]);

  const [submissions, setSubmissions] = useState<ShotReport[]>([]);

  const [dataDumps, setDataDumps] = useState<DataDumpRecord[]>([]);

  // Supabase-backed notifications (authoritative DB source)
  const [notifications, setNotifications] = useState<AssignmentNotification[]>([]);

  const [lang, setLang] = useState<LanguageType>(() => {
    const saved = localStorage.getItem('al_musawareen_lang');
    return (saved as LanguageType) || 'en';
  });

  // Supabase-backed global Safar Mode (authoritative DB source)
  const [safarMode, setSafarMode] = useState<{ userId: string; status: SafarModeStatus } | null>(null);
  const [safarModeRetry, setSafarModeRetry] = useState(0);
  const safarModeStatus = safarMode?.userId === authenticatedUserId ? safarMode.status : 'loading';

  // Supabase-backed Sharaf Event Types List
  const [sharafEvents, setSharafEvents] = useState<SharafEventDef[]>([]);

  // Supabase-backed Sharaf Allocations List
  const [sharafAllocations, setSharafAllocations] = useState<SharafAllocation[]>([]);

  // Supabase-backed Predefined Miqaats List
  const [miqaats, setMiqaats] = useState<MiqaatDef[]>([]);

  // Supabase-backed Coverage Zones List
  const [zones, setZones] = useState<Zone[]>([]);

  // Supabase-backed Touch Points (Topics) List
  const [topics, setTopics] = useState<Topic[]>([]);

  // Supabase-backed Miqaat Requests (authoritative DB source)
  const [miqaatRequests, setMiqaatRequests] = useState<MiqaatRequest[]>([]);

  const [registrationPhotoNotice, setRegistrationPhotoNotice] = useState('');
  const [activeView, setActiveView] = useState<string>(() => {
    const authAction = detectAuthActionFromUrl();
    if (authAction === 'recovery') return 'resetPassword';

    const savedUser = localStorage.getItem('al_musawareen_session');
    if (savedUser) {
      try {
        const parsed = JSON.parse(savedUser) as UserProfile;
        return parsed.role === 'admin' ? 'admin' : 'submit';
      } catch {
        return 'public';
      }
    }
    return 'public';
  });

  // 2. Persistence Hooks
  // Operational entities are Supabase-authoritative. localStorage is used only
  // for non-authoritative UI preferences/session convenience.
  useEffect(() => {
    localStorage.setItem('al_musawareen_lang', lang);
  }, [lang]);

  // Load and listen to Supabase Auth State
  useEffect(() => {
    const authAction = detectAuthActionFromUrl();
    let authEventReceived = false;

    if (authAction === 'recovery') {
      setActiveView('resetPassword');
    }

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      authEventReceived = true;
      const userId = session?.user.id ?? null;
      authUserIdRef.current = userId;
      setAuthenticatedUserId(userId);
      setCanRecoverEmail(session?.user.app_metadata.it_support === true);
      setAuthInitialized(true);

      if (event === 'PASSWORD_RECOVERY') {
        setProfileReady(true);
        setActiveView('resetPassword');
        return;
      }

      if (event === 'SIGNED_OUT' || !session?.user) {
        setCurrentUser(null);
        setProfileEditorUserId(null);
        setUsers([]);
        membersOwnerIdRef.current = null;
        setProfileReady(true);
        setMembersLoadState('idle');
        setMembersLoadError('');
        localStorage.removeItem('al_musawareen_session');
        setActiveView(prev => {
          const persistentViews = ['pendingApproval', 'accountRejected', 'login', 'register', 'forgotPassword', 'resetPassword'];
          return persistentViews.includes(prev) ? prev : 'public';
        });
      } else if (authAction !== 'recovery') {
        if (event === 'SIGNED_IN' || event === 'INITIAL_SESSION' || event === 'USER_UPDATED') {
          if (event !== 'USER_UPDATED') {
            setCurrentUser(null);
            setProfileReady(false);
            localStorage.removeItem('al_musawareen_session');
          }
          window.setTimeout(() => {
            void loadUserProfile(session.user.id);
          }, 0);
        }
      } else {
        setProfileReady(true);
        setActiveView('resetPassword');
      }
    });

    void supabase.auth.getSession().then(({ data: { session }, error }) => {
      if (authEventReceived) return;
      if (error) throw error;

      const userId = session?.user.id ?? null;
      authUserIdRef.current = userId;
      setAuthenticatedUserId(userId);
      setCanRecoverEmail(session?.user.app_metadata.it_support === true);
      setAuthInitialized(true);

      if (authAction === 'recovery') {
        setProfileReady(true);
        setActiveView('resetPassword');
      } else if (session?.user) {
        setCurrentUser(null);
        setProfileReady(false);
        localStorage.removeItem('al_musawareen_session');
        window.setTimeout(() => {
          void loadUserProfile(session.user.id);
        }, 0);
      } else {
        setCurrentUser(null);
        setProfileReady(true);
        localStorage.removeItem('al_musawareen_session');
        setActiveView('public');
      }
    }).catch(error => {
      if (authEventReceived) return;
      console.error('Failed to initialize Supabase authentication:', error);
      authUserIdRef.current = null;
      setAuthenticatedUserId(null);
      setCurrentUser(null);
      localStorage.removeItem('al_musawareen_session');
      setProfileReady(true);
      setAuthInitialized(true);
      setActiveView(authAction === 'recovery' ? 'resetPassword' : 'public');
    });

    return () => {
      subscription.unsubscribe();
    };
  }, []);

  // Load shared operational data only after Supabase has restored an authenticated session.
  useEffect(() => {
    if (!authenticatedUserId || !profileReady) {
      if (authenticatedUserId) return;
      setUsers([]);
      membersOwnerIdRef.current = null;
      setMembersLoadState('idle');
      setMembersLoadError('');
      return;
    }

    let isCurrent = true;
    let membersLoaded = false;
    if (membersOwnerIdRef.current !== authenticatedUserId) {
      setUsers([]);
      membersOwnerIdRef.current = authenticatedUserId;
    }
    setMembersLoadState('loading');
    setMembersLoadError('');

    const fetchMembersAndDumps = async () => {
      try {
        const { data: dbMembers, error: membersError } = await supabase.from('members').select('*');
        if (membersError) throw membersError;
        if (!isCurrent) return;

        const mappedMembers: UserProfile[] = (dbMembers || []).map(member => ({
          ...mapMemberDetails(member),
          itsNumber: member.its_id,
          role: member.role as any,
          roles: member.roles || (member.role ? [member.role] : undefined),
          hrPermissions: member.hr_permissions || (member.role === 'coordinator' ? DEFAULT_HR_PERMISSIONS : undefined),
          mobile: member.mobile,
          email: member.email,
          avatarUrl: member.dp_url || member.avatar_url || member.avatarUrl,
          status: member.status as any,
          sharafStatus: member.sharaf_status as any,
          sharafZone: member.sharaf_zone,
          sharafSeat: member.sharaf_seat,
          createdAt: member.created_at
        }));

        setUsers(mappedMembers);
        membersLoaded = true;
        setMembersLoadState('loaded');

        setCurrentUser(prevUser => {
          if (!prevUser) return null;
          const dbMatch = mappedMembers.find(m => m.itsNumber === prevUser.itsNumber);
          if (dbMatch) {
            const updatedUser = {
              ...prevUser,
              avatarUrl: dbMatch.avatarUrl || prevUser.avatarUrl,
              hrPermissions: dbMatch.hrPermissions || prevUser.hrPermissions,
              roles: dbMatch.roles || prevUser.roles
            };
            localStorage.setItem('al_musawareen_session', JSON.stringify(updatedUser));
            return updatedUser;
          }
          return prevUser;
        });

        // Fetch Assignments from Supabase
        const { data: dbAssignments, error: assignErr } = await supabase
          .from('assignments')
          .select('*')
          .order('date', { ascending: false });
        if (!isCurrent) return;
        if (!assignErr && dbAssignments) {
          setAssignments(dbAssignments.map(mapAssignmentFromDb));
        } else if (assignErr) {
          console.warn('Failed to load assignments from Supabase:', assignErr);
        }

        // Fetch Assignment Notifications from Supabase
        const { data: dbNotifs, error: notifsErr } = await supabase
          .from('assignment_notifications')
          .select('*')
          .order('timestamp', { ascending: false });
        if (!isCurrent) return;
        if (!notifsErr && dbNotifs) {
          setNotifications(dbNotifs.map(mapNotificationFromDb));
        } else if (notifsErr) {
          console.warn('Failed to load notifications from Supabase:', notifsErr);
        }

        // Fetch Data Dump records from Supabase
        const { data: dbDumps, error: dumpErr } = await supabase.from('data_dumps').select('*');
        if (!isCurrent) return;
        if (!dumpErr && dbDumps) {
          const mappedDumps: DataDumpRecord[] = dbDumps.map(d => ({
            id: d.id,
            assignmentId: d.assignment_id || undefined,
            sharafAllocationId: d.sharaf_allocation_id || undefined,
            itsNumber: d.its_number,
            eventName: d.event_name || undefined,
            date: d.date || undefined,
            zone: d.zone || undefined,
            cardReceived: Boolean(d.card_received),
            cardReceivedAt: d.card_received_at || undefined,
            cardReceivedBy: d.card_received_by || undefined,
            cardCopied: Boolean(d.card_copied),
            cardCopiedAt: d.card_copied_at || undefined,
            cardCopiedBy: d.card_copied_by || undefined,
            notes: d.notes || undefined,
            cardNotes: d.card_notes || undefined,
            touchPointCompletionMode: d.touch_point_completion_mode || undefined,
            completionPercentOverride: d.completion_percent_override || undefined,
            completedTouchPoints: d.completed_touch_points || undefined,
            createdAt: d.created_at,
            updatedAt: d.updated_at
          }));
          setDataDumps(mappedDumps);
        }

        // Fetch Shot Reports from Supabase
        const { data: dbReports, error: reportsErr } = await supabase.from('shot_reports').select('*');
        if (!isCurrent) return;
        if (!reportsErr && dbReports && dbReports.length > 0) {
          const mappedReports: ShotReport[] = dbReports.map(sr => ({
            id: sr.id,
            itsNumber: sr.its_number,
            userName: sr.user_name,
            assignmentId: sr.assignment_id || undefined,
            assignmentTitle: sr.assignment_title,
            driveLink: sr.drive_link || undefined,
            submissionMethod: sr.submission_method || 'drive',
            touchPointCompletionMode: sr.touch_point_completion_mode || 'exact',
            completionPercentOverride: sr.completion_percent_override || undefined,
            completedTouchPoints: sr.completed_touch_points || [],
            adminOverride: sr.admin_override || undefined,
            redStarFlags: sr.red_star_flags || undefined,
            timestamp: sr.timestamp,
            notes: sr.notes || undefined,
            grade: sr.grade || 'Pending'
          }));
          setSubmissions(mappedReports);
        }

        // Fetch Miqaat Requests from Supabase
        const { data: dbMiqaatReqs, error: miqaatReqsErr } = await supabase
          .from('miqaat_requests')
          .select('*')
          .order('created_at', { ascending: false });
        if (!isCurrent) return;
        if (!miqaatReqsErr && dbMiqaatReqs) {
          setMiqaatRequests(dbMiqaatReqs.map(mapMiqaatRequestFromDb));
        } else if (miqaatReqsErr) {
          console.warn('Failed to load miqaat requests from Supabase:', miqaatReqsErr);
        }

        // Fetch Sharaf Allocations from Supabase
        const { data: dbAllocations, error: allocErr } = await supabase
          .from('sharaf_allocations')
          .select('*')
          .order('date', { ascending: false });
        if (!isCurrent) return;
        if (!allocErr && dbAllocations) {
          setSharafAllocations(dbAllocations.map(mapSharafAllocationFromDb));
        } else if (allocErr) {
          console.warn('Failed to load sharaf allocations from Supabase:', allocErr);
        }

        // Fetch Sharaf Events from Supabase
        const { data: dbEvents, error: eventsErr } = await supabase
          .from('sharaf_events')
          .select('*')
          .order('name', { ascending: true });
        if (!isCurrent) return;
        if (!eventsErr && dbEvents) {
          setSharafEvents(dbEvents.map(mapSharafEventFromDb));
        } else if (eventsErr) {
          console.warn('Failed to load sharaf events from Supabase:', eventsErr);
        }

        // Fetch Miqaats from Supabase
        const { data: dbMiqaats, error: miqaatsErr } = await supabase
          .from('miqaats')
          .select('*')
          .order('name', { ascending: true });
        if (!isCurrent) return;
        if (!miqaatsErr && dbMiqaats) {
          setMiqaats(dbMiqaats.map(mapMiqaatFromDb));
        } else if (miqaatsErr) {
          console.warn('Failed to load miqaats from Supabase:', miqaatsErr);
        }

        // Fetch Zones from Supabase
        const { data: dbZones, error: zonesErr } = await supabase
          .from('zones')
          .select('*')
          .order('name', { ascending: true });
        if (!isCurrent) return;
        if (!zonesErr && dbZones) {
          setZones(dbZones.map(mapZoneFromDb));
        } else if (zonesErr) {
          console.warn('Failed to load zones from Supabase:', zonesErr);
        }

        // Fetch Topics from Supabase
        const { data: dbTopics, error: topicsErr } = await supabase
          .from('topics')
          .select('*')
          .order('name', { ascending: true });
        if (!isCurrent) return;
        if (!topicsErr && dbTopics) {
          setTopics(dbTopics.map(mapTopicFromDb));
        } else if (topicsErr) {
          console.warn('Failed to load topics from Supabase:', topicsErr);
        }

      } catch (err) {
        if (!isCurrent) return;
        console.warn('Could not fetch data from Supabase:', err);
        if (!membersLoaded) {
          const message = err && typeof err === 'object' && 'message' in err && typeof err.message === 'string'
            ? err.message
            : 'Unable to load member records.';
          setMembersLoadError(message);
          setMembersLoadState('error');
        }
      }
    };

    void fetchMembersAndDumps();
    return () => {
      isCurrent = false;
    };
  }, [authenticatedUserId, profileReady, membersRetry]);

  useEffect(() => {
    if (!authenticatedUserId || !profileReady) {
      setSafarMode(null);
      return;
    }

    let current = true;
    setSafarMode({ userId: authenticatedUserId, status: 'loading' });

    const loadSafarMode = async () => {
      try {
        const { data, error } = await supabase.from('app_settings')
          .select('value').eq('key', 'safar_mode').maybeSingle();
        if (error) throw error;
        if (current) setSafarMode({ userId: authenticatedUserId, status: readSafarModeStatus(data?.value) });
      } catch (error) {
        if (!current) return;
        console.warn('Failed to load Safar Mode from Supabase:', error);
        setSafarMode({ userId: authenticatedUserId, status: 'unavailable' });
      }
    };

    void loadSafarMode();
    return () => { current = false; };
  }, [authenticatedUserId, profileReady, safarModeRetry]);

  useEffect(() => {
    if (!authenticatedUserId || !profileReady) return;
    let active = true;
    const reloadAssignments = async () => {
      const { data, error } = await supabase.from('assignments').select('*').order('date', { ascending: false });
      if (active && !error && data) setAssignments(data.map(mapAssignmentFromDb));
    };
    const channel = supabase.channel(`assignments:${authenticatedUserId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'assignments' }, () => {
        void reloadAssignments();
      })
      .subscribe(status => {
        if (status === 'SUBSCRIBED') void reloadAssignments();
      });
    window.addEventListener('focus', reloadAssignments);
    return () => {
      active = false;
      window.removeEventListener('focus', reloadAssignments);
      void supabase.removeChannel(channel);
    };
  }, [authenticatedUserId, profileReady]);

  const loadUserProfile = async (userId: string) => {
    try {
      const { data: member, error } = await supabase
        .from('members')
        .select('*')
        .eq('id', userId)
        .single();

      if (authUserIdRef.current !== userId) return;
      if (error) throw error;
      
      if (member) {
        cleanAuthUrlParams();
        const avatarUrl = member.status === 'rejected' ? member.dp_url : await uploadRegistrationPhoto(userId, member.dp_url);
        if (authUserIdRef.current !== userId) return;
        setRegistrationPhotoNotice('');

        // Enforce strict Admin Approval gate: non-admin users MUST have status === 'approved'
        if (member.role !== 'admin' && member.status !== 'approved') {
          console.warn(`[Access Guard] Unapproved user ${member.its_id} (status: ${member.status}) attempted session restore. Revoking auth session.`);
          const targetView = member.status === 'rejected' ? 'accountRejected' : 'pendingApproval';
          setActiveView(targetView);
          await supabase.auth.signOut();
          setCurrentUser(null);
          localStorage.removeItem('al_musawareen_session');
          return;
        }

        const profile: UserProfile = {
          ...mapMemberDetails(member),
          itsNumber: member.its_id,
          role: member.role as any,
          roles: member.roles || (member.role ? [member.role] : undefined),
          hrPermissions: member.hr_permissions || (member.role === 'coordinator' ? DEFAULT_HR_PERMISSIONS : undefined),
          mobile: member.mobile,
          email: member.email,
          avatarUrl: avatarUrl ?? undefined,
          status: member.status as any,
          sharafStatus: member.sharaf_status as any,
          sharafZone: member.sharaf_zone,
          sharafSeat: member.sharaf_seat,
          createdAt: member.created_at
        };
        setCurrentUser(profile);
        setProfileReady(true);
        localStorage.setItem('al_musawareen_session', JSON.stringify(profile));
        setActiveView(prev => {
          if (prev === 'public' || prev === 'login' || prev === 'register' || prev === 'forgotPassword' || prev === 'resetPassword') {
            return profile.role === 'admin' ? 'admin' : 'submit';
          }
          return prev;
        });
      } else {
        // Authenticated user has no public.members record -> enforce ITS registration
        console.warn(`[Access Guard] Authenticated user ${userId} has no registered member profile. Revoking session.`);
        await supabase.auth.signOut();
        setCurrentUser(null);
        localStorage.removeItem('al_musawareen_session');
        cleanAuthUrlParams();
        setActiveView('login');
      }
    } catch (err) {
      console.error('Failed to load user profile:', err);
      if (authUserIdRef.current === userId) {
        setCurrentUser(null);
        localStorage.removeItem('al_musawareen_session');
        setProfileReady(true);
        setActiveView('login');
      }
    }
  };

  // Handle current user session update
  const handleLoginSuccess = (user: UserProfile) => {
    setCurrentUser(user);
    setProfileReady(true);
    localStorage.setItem('al_musawareen_session', JSON.stringify(user));
    if (user.role === 'admin') {
      setActiveView('admin');
    } else {
      setActiveView('submit');
    }
  };

  const handleLogout = async () => {
    await supabase.auth.signOut();
    setCurrentUser(null);
    localStorage.removeItem('al_musawareen_session');
    setActiveView('public');
  };

  const applyMemberProfileUpdate = (its: string, fields: Partial<UserProfile>) => {
    setUsers(prev => prev.map(u => u.itsNumber === its ? { ...u, ...fields } : u));
    setCurrentUser(prev => {
      if (prev && prev.itsNumber === its) {
        const updated = { ...prev, ...fields };
        localStorage.setItem('al_musawareen_session', JSON.stringify(updated));
        return updated;
      }
      return prev;
    });
  };

  const handleUpdateAvatar = (its: string, avatarUrl: string) => {
    applyMemberProfileUpdate(its, { avatarUrl });
  };

  const handleSaveMemberProfile = async (updates: MemberDetailsUpdate) => {
    const userId = authenticatedUserId;
    const its = currentUser?.itsNumber;
    if (!userId || !its) throw new Error('Please sign in again to edit your profile.');

    const { data, error } = await supabase.from('members')
      .update(updates)
      .eq('id', userId)
      .eq('its_id', its)
      .select(memberDetailsColumns)
      .single();
    if (error) {
      console.error('Could not save the member profile:', error.message);
      throw new Error('Could not save your profile. Please try again.');
    }

    if (authUserIdRef.current === userId) applyMemberProfileUpdate(its, mapMemberDetails(data));
  };

  type OperationalEmailType =
    | 'assignment_created'
    | 'assignment_updated'
    | 'assignment_graded'
    | 'assignment_rating_updated'
    | 'assignment_response_admin'
    | 'miqaat_request'
    | 'sharaf_allocated'
    | 'sharaf_updated'
    | 'registration_approved'
    | 'registration_rejected';

  const sendOperationalEmail = async (
    notificationType: OperationalEmailType,
    recipientItsNumbers?: string[],
    data?: Record<string, string | number | boolean | null | undefined>
  ): Promise<boolean> => {
    try {
      const { data: result, error } = await supabase.functions.invoke<{
        ok: boolean;
        attempted: number;
        sent: number;
        failed: number;
      }>('send-operational-email', {
        body: {
          notificationType,
          ...(recipientItsNumbers && recipientItsNumbers.length > 0 ? { recipientItsNumbers } : {}),
          ...(data ? { data } : {})
        }
      });

      if (error) {
        console.warn(`Operational email failed for ${notificationType}:`, error);
        return false;
      }

      if (!result || !result.ok || result.failed > 0) {
        console.warn(`Operational email was not fully delivered for ${notificationType}:`, {
          attempted: result?.attempted,
          sent: result?.sent,
          failed: result?.failed
        });
        return false;
      }

      return true;
    } catch (err) {
      // The database operation is authoritative. Email failure must never undo it.
      console.warn(`Operational email failed for ${notificationType}:`, err);
      return false;
    }
  };

  const assignmentLabel = (assignment?: Assignment | null) =>
    assignment?.miqaatName || assignment?.zone || 'Assignment';

  const buildAssignmentChangeSummary = (
    previous: Assignment | undefined,
    next: Assignment
  ): string => {
    if (!previous) return 'Assignment details were updated.';

    const changes: string[] = [];
    const addChange = (label: string, before: unknown, after: unknown) => {
      const beforeText = Array.isArray(before) ? before.join(', ') : String(before ?? '').trim();
      const afterText = Array.isArray(after) ? after.join(', ') : String(after ?? '').trim();
      if (beforeText !== afterText) {
        changes.push(`${label}: ${beforeText || '—'} → ${afterText || '—'}`);
      }
    };

    addChange('Date', previous.date, next.date);
    addChange('From time', previous.fromTime, next.fromTime);
    addChange('To time', previous.toTime || previous.endTime, next.toTime || next.endTime);
    addChange('Zone', previous.zone, next.zone);
    addChange('Miqaat', previous.miqaatName, next.miqaatName);
    addChange('Touch points', previous.topics || previous.topic, next.topics || next.topic);
    addChange('Status', previous.status, next.status);

    const previousUsers = [...previous.assignedUsers].sort();
    const nextUsers = [...next.assignedUsers].sort();
    if (previousUsers.join(',') !== nextUsers.join(',')) {
      changes.push('Assigned members were updated.');
    }

    return changes.length > 0 ? changes.join(' | ') : 'Assignment details were updated.';
  };

  // 3. Operational State Mutation Functions (Callbacks)
  
  // A. Approve a pending user registration (with optional custom HR permissions)
  const handleApproveUser = async (its: string, permissions?: HRPermissions) => {
    const existing = users.find(u => u.itsNumber === its);
    const existingRoles = existing ? getUserRoles(existing) : ['photographer' as UserRole];
    const hrPermsToApply = permissions || existing?.hrPermissions || (existing?.role === 'coordinator' || existingRoles.includes('coordinator') ? DEFAULT_HR_PERMISSIONS : undefined);

    try {
      const { data, error } = await supabase
        .from('members')
        .update({
          status: 'approved',
          roles: existingRoles,
          hr_permissions: hrPermsToApply
        })
        .eq('its_id', its)
        .select()
        .single();

      if (error) throw error;

      setUsers(prev => prev.map(u => u.itsNumber === its ? {
        ...u,
        status: 'approved',
        roles: existingRoles,
        hrPermissions: hrPermsToApply
      } : u));

      if (currentUser?.itsNumber === its && data) {
        await loadUserProfile(data.id);
      }

      await sendOperationalEmail('registration_approved', [its]);
    } catch (err) {
      console.warn('Failed to sync approval to Supabase database:', err);
      throw err;
    }
  };

  // Grant, extend, revoke HR permissions, or update user roles.
  // Supabase is authoritative: only update local UI state after the DB write succeeds.
  const handleUpdateUserPermissions = async (its: string, newRoles: UserRole[], permissions?: HRPermissions) => {
    const updatedRoles = Array.from(new Set(newRoles));
    const primaryRole = updatedRoles.includes('admin')
      ? 'admin'
      : updatedRoles[0] || 'photographer';

    try {
      const { data, error } = await supabase
        .from('members')
        .update({
          role: primaryRole,
          roles: updatedRoles,
          hr_permissions: permissions ?? null
        })
        .eq('its_id', its)
        .select()
        .single();

      if (error) throw error;

      setUsers(prev => prev.map(u => {
        if (u.itsNumber !== its) return u;
        return {
          ...u,
          role: data.role as UserRole,
          roles: data.roles || updatedRoles,
          hrPermissions: data.hr_permissions || undefined
        };
      }));

      setCurrentUser(prev => {
        if (!prev || prev.itsNumber !== its) return prev;

        const updated: UserProfile = {
          ...prev,
          role: data.role as UserRole,
          roles: data.roles || updatedRoles,
          hrPermissions: data.hr_permissions || undefined
        };

        localStorage.setItem('al_musawareen_session', JSON.stringify(updated));
        return updated;
      });
    } catch (err) {
      console.warn('Could not sync user permissions to Supabase:', err);
      throw err;
    }
  };

  // Data Dump update handler.
  // Supabase is authoritative: only reflect the saved canonical row after upsert succeeds.
  const handleUpdateDataDump = async (record: DataDumpRecord) => {
    try {
      const conflictTarget = record.sharafAllocationId ? 'sharaf_allocation_id,its_number' : 'assignment_id,its_number';
      const { data, error } = await supabase.from('data_dumps').upsert({
        assignment_id: record.assignmentId || null,
        sharaf_allocation_id: record.sharafAllocationId || null,
        its_number: record.itsNumber,
        event_name: record.eventName,
        date: record.date,
        zone: record.zone,
        card_received: record.cardReceived,
        card_received_at: record.cardReceivedAt,
        card_received_by: record.cardReceivedBy,
        card_copied: record.cardCopied,
        card_copied_at: record.cardCopiedAt,
        card_copied_by: record.cardCopiedBy,
        notes: record.notes,
        card_notes: record.cardNotes || record.notes,
        touch_point_completion_mode: record.touchPointCompletionMode || 'exact',
        completion_percent_override: record.completionPercentOverride ?? null,
        completed_touch_points: record.completedTouchPoints || null,
        updated_at: new Date().toISOString()
      }, {
        onConflict: conflictTarget
      }).select().single();

      if (error) throw error;

      const saved: DataDumpRecord = {
        id: data.id,
        assignmentId: data.assignment_id || undefined,
        sharafAllocationId: data.sharaf_allocation_id || undefined,
        itsNumber: data.its_number,
        eventName: data.event_name || undefined,
        date: data.date || undefined,
        zone: data.zone || undefined,
        cardReceived: Boolean(data.card_received),
        cardReceivedAt: data.card_received_at || undefined,
        cardReceivedBy: data.card_received_by || undefined,
        cardCopied: Boolean(data.card_copied),
        cardCopiedAt: data.card_copied_at || undefined,
        cardCopiedBy: data.card_copied_by || undefined,
        notes: data.notes || undefined,
        cardNotes: data.card_notes || undefined,
        touchPointCompletionMode: data.touch_point_completion_mode || undefined,
        completionPercentOverride: data.completion_percent_override ?? undefined,
        completedTouchPoints: data.completed_touch_points || undefined,
        createdAt: data.created_at,
        updatedAt: data.updated_at
      };

      setDataDumps(prev => {
        const idx = prev.findIndex(d =>
          d.id === saved.id ||
          (saved.assignmentId && d.assignmentId === saved.assignmentId && d.itsNumber === saved.itsNumber) ||
          (saved.sharafAllocationId && d.sharafAllocationId === saved.sharafAllocationId && d.itsNumber === saved.itsNumber)
        );

        if (idx >= 0) {
          const next = [...prev];
          next[idx] = saved;
          return next;
        }

        return [saved, ...prev];
      });
    } catch (err) {
      console.warn('Could not sync data dump record to Supabase:', err);
      throw err;
    }
  };

  // B. Reject a pending user registration
  const handleRejectUser = async (its: string) => {
    try {
      const { error } = await supabase
        .from('members')
        .update({ status: 'rejected' })
        .eq('its_id', its);

      if (error) throw error;

      setUsers(prev => prev.map(u => u.itsNumber === its ? { ...u, status: 'rejected' } : u));

      await sendOperationalEmail('registration_rejected', [its]);
    } catch (err) {
      console.warn('Failed to sync rejection to Supabase database:', err);
      throw err;
    }
  };

  // C. Add a new registration from portal onboarding (remains strictly PENDING until Admin approval)
  const handleRegisterOnboard = (newUser: UserProfile, photoNotice: string) => {
    const pendingUser: UserProfile = {
      ...newUser,
      status: 'pending'
    };

    setUsers(prev => {
      const exists = prev.some(u => u.itsNumber === pendingUser.itsNumber);
      if (exists) {
        return prev.map(u => u.itsNumber === pendingUser.itsNumber ? pendingUser : u);
      }
      return [...prev, pendingUser];
    });

    setRegistrationPhotoNotice(photoNotice);
    setActiveView('pendingApproval');
  };

  // D. Create a new single assignment coverage record (Database-backed UUID generation)
  const handleAddAssignment = async (newAs: Omit<Assignment, 'id'>) => {
    const initialStatuses: Record<string, 'pending' | 'accepted' | 'declined'> = {};
    newAs.assignedUsers.forEach(its => {
      initialStatuses[its] = 'pending';
    });

    const dbPayload = mapAssignmentToDb({
      ...newAs,
      memberStatuses: initialStatuses,
      memberDeclineReasons: {}
    });

    try {
      const { data, error } = await supabase
        .from('assignments')
        .insert(dbPayload)
        .select()
        .single();

      if (error) {
        console.error('Failed to create assignment in Supabase:', error);
        throw error;
      }

      const createdAssignment = mapAssignmentFromDb(data);
      setAssignments(prev => [createdAssignment, ...prev]);

      return await sendOperationalEmail(
        'assignment_created',
        createdAssignment.assignedUsers,
        { assignmentId: createdAssignment.id, assignment: assignmentLabel(createdAssignment) }
      );
    } catch (err) {
      console.error('Error in handleAddAssignment:', err);
      throw err;
    }
  };

  // Handle photographer/videographer accept or decline response via secure server RPC
  const handleRespondAssignment = async (
    assignmentId: string,
    itsNumber: string,
    action: 'accepted' | 'declined',
    reason?: string
  ) => {
    try {
      const { data, error } = await supabase.rpc('respond_to_assignment', {
        target_assignment_id: assignmentId,
        response_status: action,
        decline_reason: reason || null
      });

      if (error) {
        console.error('Supabase respond_to_assignment error:', error);
        alert(lang === 'en' ? `Failed to submit response: ${error.message}` : `فشل إرسال الرد: ${error.message}`);
        return;
      }

      if (data) {
        const saved = mapAssignmentFromDb(data);
        setAssignments(prev => prev.map(as => as.id === saved.id ? saved : as));
      }

      await sendOperationalEmail(
        'assignment_response_admin',
        undefined,
        { assignmentId }
      );

      // Refetch notifications to sync newly created server notification
      const { data: dbNotifs } = await supabase
        .from('assignment_notifications')
        .select('*')
        .order('timestamp', { ascending: false });
      if (dbNotifs) {
        setNotifications(dbNotifs.map(mapNotificationFromDb));
      }
    } catch (err) {
      console.error('Error in handleRespondAssignment:', err);
    }
  };

  // Handle Admin slot reassignment when a member declines
  const handleReassignSlot = async (assignmentId: string, oldIts: string, newIts: string) => {
    const target = assignments.find(a => a.id === assignmentId);
    if (!target) return;

    const updatedUsers = target.assignedUsers.map(u => u === oldIts ? newIts : u);
    if (!updatedUsers.includes(newIts)) {
      updatedUsers.push(newIts);
    }
    const updatedStatuses = { ...(target.memberStatuses || {}) };
    delete updatedStatuses[oldIts];
    updatedStatuses[newIts] = 'pending';

    const updatedReasons = { ...(target.memberDeclineReasons || {}) };
    delete updatedReasons[oldIts];

    const updatedAssignment: Assignment = {
      ...target,
      assignedUsers: updatedUsers,
      memberStatuses: updatedStatuses,
      memberDeclineReasons: updatedReasons
    };

    try {
      const dbPayload = mapAssignmentToDb(updatedAssignment);
      const { data, error } = await supabase
        .from('assignments')
        .update(dbPayload)
        .eq('id', assignmentId)
        .select()
        .single();

      if (error) {
        console.error('Failed to reassign slot in Supabase:', error);
        alert(lang === 'en' ? `Failed to reassign slot: ${error.message}` : `فشل إعادة التكليف: ${error.message}`);
        return;
      }

      const saved = mapAssignmentFromDb(data);
      setAssignments(prev => prev.map(as => as.id === saved.id ? saved : as));

      await sendOperationalEmail(
        'assignment_updated',
        Array.from(new Set([oldIts, newIts])),
        {
          assignment: assignmentLabel(saved),
          changeSummary: 'Assigned member allocation was updated.'
        }
      );
    } catch (err) {
      console.error('Error in handleReassignSlot:', err);
    }
  };

  const handleDeleteAssignment = async (assignmentId: string): Promise<void> => {
    if (!currentUser || currentUser.status !== 'approved' || !hasRole(currentUser, 'admin')) {
      throw new Error('Approved administrator access required.');
    }
    const { data, error } = await supabase.rpc('delete_assignment_safely', {
      target_assignment_id: assignmentId
    });
    if (error) throw new Error(error.message);
    if (!data) throw new Error('Assignment deletion was not confirmed.');
    const saved = mapAssignmentFromDb(data);
    // Keep the immutable history available to rating calculations.
    setAssignments(prev => prev.map(a => a.id === saved.id ? saved : a));
  };

  const handleUpdateAssignment = async (updatedAssignment: Assignment) => {
    const previousAssignment = assignments.find(a => a.id === updatedAssignment.id);

    try {
      const dbPayload = mapAssignmentToDb(updatedAssignment);
      const { data, error } = await supabase
        .from('assignments')
        .update(dbPayload)
        .eq('id', updatedAssignment.id)
        .select()
        .single();

      if (error) {
        console.error('Failed to update assignment in Supabase:', error);
        alert(lang === 'en' ? `Failed to update assignment: ${error.message}` : `فشل تحديث التكليف: ${error.message}`);
        return;
      }

      const saved = mapAssignmentFromDb(data);
      setAssignments(prev => prev.map(as => as.id === saved.id ? saved : as));

      const affectedItsNumbers = Array.from(new Set([
        ...(previousAssignment?.assignedUsers || []),
        ...saved.assignedUsers
      ]));

      await sendOperationalEmail(
        'assignment_updated',
        affectedItsNumbers,
        {
          assignment: assignmentLabel(saved),
          changeSummary: buildAssignmentChangeSummary(previousAssignment, saved)
        }
      );
    } catch (err) {
      console.error('Error in handleUpdateAssignment:', err);
    }
  };

  const handleMarkNotificationRead = async (id: string) => {
    setNotifications(prev => prev.map(n => n.id === id ? { ...n, read: true } : n));
    try {
      const { error } = await supabase
        .from('assignment_notifications')
        .update({ read: true })
        .eq('id', id);
      if (error) {
        console.warn('Failed to mark notification read in Supabase:', error);
      }
    } catch (err) {
      console.warn('Error in handleMarkNotificationRead:', err);
    }
  };

  // Add Miqaat Handler
  const handleAddMiqaat = async (name: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    if (miqaats.some(m => m.name.toLowerCase() === trimmed.toLowerCase())) return;
    const newId = `m_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    try {
      const { data, error } = await supabase
        .from('miqaats')
        .insert({ id: newId, name: trimmed })
        .select()
        .single();

      if (error) {
        console.error('Failed to add Miqaat in Supabase:', error);
        alert(lang === 'en' ? `Failed to add Miqaat: ${error.message}` : `فشل إضافة الميقات: ${error.message}`);
        return;
      }

      const created = mapMiqaatFromDb(data);
      setMiqaats(prev => [...prev, created]);
    } catch (err: any) {
      console.error('Error in handleAddMiqaat:', err);
      alert(lang === 'en' ? `Failed to add Miqaat: ${err.message}` : `فشل إضافة الميقات: ${err.message}`);
    }
  };

  // Add Zone Handlers
  const handleAddZone = async (name: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    if (zones.some(z => z.name.toLowerCase() === trimmed.toLowerCase())) return;
    const newId = `z_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    try {
      const { data, error } = await supabase
        .from('zones')
        .insert({ id: newId, name: trimmed, description: 'Custom added coverage zone' })
        .select()
        .single();

      if (error) {
        console.error('Failed to add Zone in Supabase:', error);
        alert(lang === 'en' ? `Failed to add Zone: ${error.message}` : `فشل إضافة المنطقة: ${error.message}`);
        return;
      }

      const created = mapZoneFromDb(data);
      setZones(prev => [...prev, created]);
    } catch (err: any) {
      console.error('Error in handleAddZone:', err);
      alert(lang === 'en' ? `Failed to add Zone: ${err.message}` : `فشل إضافة المنطقة: ${err.message}`);
    }
  };

  const handleBulkAddZones = async (newNames: string[]) => {
    const trimmedNames = Array.from(new Set(newNames.map(n => n.trim()).filter(Boolean)));
    const existingSet = new Set(zones.map(z => z.name.toLowerCase().trim()));
    const validNew = trimmedNames.filter(n => !existingSet.has(n.toLowerCase()));
    if (validNew.length === 0) return;

    const rowsToInsert = validNew.map((name, i) => ({
      id: `z_bulk_${Date.now()}_${i}_${Math.random().toString(36).substring(2, 6)}`,
      name,
      description: 'Bulk added coverage zone'
    }));

    try {
      const { data, error } = await supabase
        .from('zones')
        .insert(rowsToInsert)
        .select();

      if (error) {
        console.error('Failed to bulk add Zones in Supabase:', error);
        alert(lang === 'en' ? `Failed to bulk add Zones: ${error.message}` : `فشل إضافة المناطق: ${error.message}`);
        return;
      }

      if (data) {
        const createdList = data.map(mapZoneFromDb);
        setZones(prev => [...prev, ...createdList]);
      }
    } catch (err: any) {
      console.error('Error in handleBulkAddZones:', err);
      alert(lang === 'en' ? `Failed to bulk add Zones: ${err.message}` : `فشل إضافة المناطق: ${err.message}`);
    }
  };

  // Add Touch Point (Topic) Handlers
  const handleAddTopic = async (name: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    if (topics.some(t => t.name.toLowerCase() === trimmed.toLowerCase())) return;
    const newId = `t_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    try {
      const { data, error } = await supabase
        .from('topics')
        .insert({ id: newId, name: trimmed, category: 'Touch Point' })
        .select()
        .single();

      if (error) {
        console.error('Failed to add Topic in Supabase:', error);
        alert(lang === 'en' ? `Failed to add Topic: ${error.message}` : `فشل إضافة نقطة التغطية: ${error.message}`);
        return;
      }

      const created = mapTopicFromDb(data);
      setTopics(prev => [...prev, created]);
    } catch (err: any) {
      console.error('Error in handleAddTopic:', err);
      alert(lang === 'en' ? `Failed to add Topic: ${err.message}` : `فشل إضافة نقطة التغطية: ${err.message}`);
    }
  };

  const handleBulkAddTopics = async (newNames: string[]) => {
    const trimmedNames = Array.from(new Set(newNames.map(n => n.trim()).filter(Boolean)));
    const existingSet = new Set(topics.map(t => t.name.toLowerCase().trim()));
    const validNew = trimmedNames.filter(n => !existingSet.has(n.toLowerCase()));
    if (validNew.length === 0) return;

    const rowsToInsert = validNew.map((name, i) => ({
      id: `t_bulk_${Date.now()}_${i}_${Math.random().toString(36).substring(2, 6)}`,
      name,
      category: 'Touch Point'
    }));

    try {
      const { data, error } = await supabase
        .from('topics')
        .insert(rowsToInsert)
        .select();

      if (error) {
        console.error('Failed to bulk add Topics in Supabase:', error);
        alert(lang === 'en' ? `Failed to bulk add Topics: ${error.message}` : `فشل إضافة نقاط التغطية: ${error.message}`);
        return;
      }

      if (data) {
        const createdList = data.map(mapTopicFromDb);
        setTopics(prev => [...prev, ...createdList]);
      }
    } catch (err: any) {
      console.error('Error in handleBulkAddTopics:', err);
      alert(lang === 'en' ? `Failed to bulk add Topics: ${err.message}` : `فشل إضافة نقاط التغطية: ${err.message}`);
    }
  };

  // E. Audits and grades a shot report
  const handleGradeSubmission = async (subId: string, grade: ShotReport['grade']) => {
    if (!currentUser || currentUser.status !== 'approved' || !hasRole(currentUser, 'admin')) {
      throw new Error('Approved administrator access required to grade reports.');
    }
    try {
      const { data, error } = await supabase
        .from('shot_reports')
        .update({ grade })
        .eq('id', subId)
        .select()
        .single();

      if (error) throw new Error(error.message);

      setSubmissions(prev => prev.map(sub =>
        sub.id === subId ? { ...sub, grade: data.grade || grade } : sub
      ));

      // Review notifications are queued by the database after the grade changes.
    } catch (err) {
      console.error('Failed to persist shot report grade:', err);
      throw err;
    }
  };

  // F. Submit or update a shot report
  const handleSubmitReport = async (newReport: Omit<ShotReport, 'id' | 'timestamp' | 'userName'>) => {
    const userName = users.find(u => u.itsNumber === newReport.itsNumber)?.fullName || 'Photographer';

    try {
      const existing = submissions.find(
        s => (newReport.assignmentId && s.assignmentId === newReport.assignmentId && s.itsNumber === newReport.itsNumber) ||
             (!newReport.assignmentId && s.assignmentTitle === newReport.assignmentTitle && s.itsNumber === newReport.itsNumber)
      );

      const { data: dbReport, error } = await supabase.from('shot_reports').upsert({
        its_number: newReport.itsNumber,
        user_name: userName,
        assignment_id: newReport.assignmentId || null,
        assignment_title: newReport.assignmentTitle,
        drive_link: newReport.driveLink ?? existing?.driveLink ?? null,
        submission_method: newReport.submissionMethod || existing?.submissionMethod || 'drive',
        touch_point_completion_mode: newReport.touchPointCompletionMode || existing?.touchPointCompletionMode || 'exact',
        completion_percent_override: newReport.completionPercentOverride ?? existing?.completionPercentOverride ?? null,
        completed_touch_points: newReport.completedTouchPoints || existing?.completedTouchPoints || null,
        notes: newReport.notes ?? existing?.notes ?? null,
        grade: existing?.grade || newReport.grade || 'Pending',
        timestamp: new Date().toISOString()
      }, {
        onConflict: 'assignment_id,its_number'
      }).select().single();

      if (error) throw error;

      const saved: ShotReport = {
        id: dbReport.id,
        itsNumber: dbReport.its_number,
        userName: dbReport.user_name,
        assignmentId: dbReport.assignment_id || undefined,
        assignmentTitle: dbReport.assignment_title,
        driveLink: dbReport.drive_link || undefined,
        submissionMethod: dbReport.submission_method || 'drive',
        touchPointCompletionMode: dbReport.touch_point_completion_mode || 'exact',
        completionPercentOverride: dbReport.completion_percent_override ?? undefined,
        completedTouchPoints: dbReport.completed_touch_points || [],
        adminOverride: dbReport.admin_override || undefined,
        redStarFlags: dbReport.red_star_flags || undefined,
        timestamp: dbReport.timestamp,
        notes: dbReport.notes || undefined,
        grade: dbReport.grade || 'Pending'
      };

      setSubmissions(prev => {
        const filtered = prev.filter(s =>
          !(saved.assignmentId && s.assignmentId === saved.assignmentId && s.itsNumber === saved.itsNumber) &&
          !(!saved.assignmentId && s.assignmentTitle === saved.assignmentTitle && s.itsNumber === saved.itsNumber)
        );
        return [saved, ...filtered];
      });
    } catch (err) {
      console.error('Could not sync shot report to Supabase:', err);
      throw err;
    }
  };

  // Persist legacy member Sharaf seating to Supabase.
  const handleAllocateSharaf = async (its: string, zone: string, seat: string) => {
    try {
      const { data, error } = await supabase
        .from('members')
        .update({
          sharaf_status: 'granted',
          sharaf_zone: zone,
          sharaf_seat: seat
        })
        .eq('its_id', its)
        .select()
        .single();

      if (error) throw error;

      setUsers(prev => prev.map(u => u.itsNumber === its ? {
        ...u,
        sharafStatus: data.sharaf_status || 'granted',
        sharafZone: data.sharaf_zone || zone,
        sharafSeat: data.sharaf_seat || seat
      } : u));

      await sendOperationalEmail(
        'sharaf_allocated',
        [its],
        {
          event: 'Sharaf seating',
          location: [zone, seat].filter(Boolean).join(' · ') || 'Please check the portal'
        }
      );
    } catch (err) {
      console.error('Failed to persist Sharaf seating:', err);
      throw err;
    }
  };

  // Persist star-rating overrides to the shot report before reflecting them in UI.
  const handleSaveRatingOverride = async (
    reportId: string,
    goldStars: number,
    redStars: number,
    note: string,
    isOverride: boolean
  ) => {
    const adminOverride = { goldStars, redStars, isOverride, note };

    try {
      const { data, error } = await supabase
        .from('shot_reports')
        .update({ admin_override: adminOverride })
        .eq('id', reportId)
        .select('id, its_number, admin_override')
        .single();

      if (error) throw error;

      setSubmissions(prev => prev.map(sub =>
        sub.id === reportId
          ? { ...sub, adminOverride: data.admin_override || adminOverride }
          : sub
      ));

      if (data.its_number) {
        await sendOperationalEmail('assignment_rating_updated', [data.its_number]);
      }
    } catch (err) {
      console.error('Failed to persist star rating override:', err);
      throw err;
    }
  };


  // Sharaf Event Allocation Handlers
  const handleToggleSafarMode = async (enabled: boolean) => {
    const userId = authUserIdRef.current;
    if (!userId) return;

    try {
      const userRes = await supabase.auth.getUser();
      const { error } = await supabase
        .from('app_settings')
        .upsert({
          key: 'safar_mode',
          value: enabled,
          updated_at: new Date().toISOString(),
          updated_by: userRes.data.user?.id || null
        });

      if (error) {
        console.error('Failed to toggle Safar Mode in Supabase:', error);
        alert(lang === 'en' ? `Failed to update Safar Mode: ${error.message}` : `فشل تحديث وضع السفر: ${error.message}`);
        return;
      }

      if (authUserIdRef.current !== userId) return;
      setSafarMode({ userId, status: enabled ? 'active' : 'inactive' });
      if (!enabled && activeView === 'sharaf') {
        setActiveView(currentUser?.role === 'admin' ? 'admin' : 'submit');
      }
    } catch (err: any) {
      console.error('Error in handleToggleSafarMode:', err);
      alert(lang === 'en' ? `Failed to update Safar Mode: ${err.message}` : `فشل تحديث وضع السفر: ${err.message}`);
    }
  };

  const handleAddSharafAllocation = async (newAlloc: Omit<SharafAllocation, 'id'>) => {
    try {
      const dbPayload = mapSharafAllocationToDb(newAlloc);
      const { data, error } = await supabase
        .from('sharaf_allocations')
        .insert(dbPayload)
        .select()
        .single();

      if (error) throw error;

      const created = mapSharafAllocationFromDb(data);
      setSharafAllocations(prev => [created, ...prev]);

      await sendOperationalEmail(
        'sharaf_allocated',
        [created.itsNumber],
        {
          event: created.eventType,
          date: created.date || 'Date to be confirmed',
          location: created.location || created.zone || 'Location to be confirmed'
        }
      );
    } catch (err: any) {
      console.error('Error in handleAddSharafAllocation:', err);
      throw err;
    }
  };

  const handleRemoveSharafAllocation = async (allocId: string) => {
    try {
      const { error } = await supabase
        .from('sharaf_allocations')
        .delete()
        .eq('id', allocId);

      if (error) {
        console.error('Failed to remove Sharaf allocation in Supabase:', error);
        alert(lang === 'en' ? `Failed to remove allocation: ${error.message}` : `فشل حذف التخصيص: ${error.message}`);
        return;
      }

      setSharafAllocations(prev => prev.filter(a => a.id !== allocId));
    } catch (err: any) {
      console.error('Error in handleRemoveSharafAllocation:', err);
      alert(lang === 'en' ? `Failed to remove allocation: ${err.message}` : `فشل حذف التخصيص: ${err.message}`);
    }
  };

  const handleBulkAssignSharaf = async (newAllocations: Omit<SharafAllocation, 'id'>[]) => {
    if (newAllocations.length === 0) return;
    try {
      const dbPayloads = newAllocations.map(mapSharafAllocationToDb);
      const { data, error } = await supabase
        .from('sharaf_allocations')
        .insert(dbPayloads)
        .select();

      if (error) throw error;

      if (data) {
        const createdList = data.map(mapSharafAllocationFromDb);
        setSharafAllocations(prev => [...createdList, ...prev]);

        await Promise.all(createdList.map(created =>
          sendOperationalEmail(
            'sharaf_allocated',
            [created.itsNumber],
            {
              event: created.eventType,
              date: created.date || 'Date to be confirmed',
              location: created.location || created.zone || 'Location to be confirmed'
            }
          )
        ));
      }
    } catch (err: any) {
      console.error('Error in handleBulkAssignSharaf:', err);
      throw err;
    }
  };

  const handleCreateCustomEvent = async (name: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    const newId = trimmed.toLowerCase().replace(/[^a-z0-9]/g, '_');
    if (sharafEvents.some(e => e.id === newId || e.name.toLowerCase() === trimmed.toLowerCase())) {
      alert(lang === 'en' ? 'An event with this name already exists.' : 'توجد مناسبة بهذا الاسم بالفعل.');
      return;
    }

    try {
      const { data, error } = await supabase
        .from('sharaf_events')
        .insert({
          id: newId,
          name: trimmed,
          is_default: false
        })
        .select()
        .single();

      if (error) {
        console.error('Failed to create custom Sharaf event in Supabase:', error);
        alert(lang === 'en' ? `Failed to create event: ${error.message}` : `فشل إنشاء المناسبة: ${error.message}`);
        return;
      }

      const created = mapSharafEventFromDb(data);
      setSharafEvents(prev => [...prev, created]);
    } catch (err: any) {
      console.error('Error in handleCreateCustomEvent:', err);
      alert(lang === 'en' ? `Failed to create event: ${err.message}` : `فشل إنشاء المناسبة: ${err.message}`);
    }
  };

  const handleDeleteCustomEvent = async (eventId: string) => {
    const eventToDelete = sharafEvents.find(e => e.id === eventId);
    if (!eventToDelete) return;
    if (eventToDelete.isDefault) {
      alert(lang === 'en' ? 'Default event types cannot be deleted.' : 'لا يمكن حذف المناسبات الافتراضية.');
      return;
    }

    const countAllocated = sharafAllocations.filter(a => a.eventType.toLowerCase() === eventToDelete.name.toLowerCase()).length;
    if (countAllocated > 0) {
      const confirmDelete = window.confirm(
        lang === 'en'
          ? `${countAllocated} member(s) are allocated to this event. Deleting will remove their Sharaf allocation for it. Continue?`
          : `يوجد ${countAllocated} من الأعضاء المخصصين لهذه المناسبة. سيؤدي الحذف إلى إزالة تخصيصهم. هل تريد المتابعة؟`
      );
      if (!confirmDelete) return;
    }

    try {
      const { error } = await supabase
        .from('sharaf_events')
        .delete()
        .eq('id', eventId);

      if (error) {
        console.error('Failed to delete custom event in Supabase:', error);
        alert(lang === 'en' ? `Failed to delete event: ${error.message}` : `فشل حذف المناسبة: ${error.message}`);
        return;
      }

      setSharafEvents(prev => prev.filter(e => e.id !== eventId));
    } catch (err: any) {
      console.error('Error in handleDeleteCustomEvent:', err);
      alert(lang === 'en' ? `Failed to delete event: ${err.message}` : `فشل حذف المناسبة: ${err.message}`);
    }
  };

  // Miqaat Request Handlers (Database-backed UUID generation)
  const handleAddMiqaatRequest = async (newRequest: Omit<MiqaatRequest, 'id' | 'createdAt'>) => {
    try {
      const dbPayload = mapMiqaatRequestToDb({
        ...newRequest,
        createdBy: currentUser?.itsNumber || newRequest.createdBy
      });

      const { data, error } = await supabase
        .from('miqaat_requests')
        .insert(dbPayload)
        .select()
        .single();

      if (error) throw error;

      const saved = mapMiqaatRequestFromDb(data);
      setMiqaatRequests(prev => [saved, ...prev]);

      const requestedItsNumbers = Object.keys(saved.memberResponses || {});
      await sendOperationalEmail(
        'miqaat_request',
        requestedItsNumbers,
        {
          miqaat: saved.miqaatName,
          date: saved.fromDate === saved.toDate
            ? saved.fromDate
            : `${saved.fromDate} to ${saved.toDate}`
        }
      );
    } catch (err) {
      console.error('Error in handleAddMiqaatRequest:', err);
      throw err;
    }
  };

  const handleRespondMiqaatRequest = async (
    requestId: string,
    itsNumber: string,
    status: 'accepted' | 'declined',
    declineReason?: string
  ) => {
    try {
      const { data, error } = await supabase.rpc('respond_to_miqaat_request', {
        target_request_id: requestId,
        response_status: status,
        decline_reason: declineReason || null
      });

      if (error) {
        console.error('Supabase respond_to_miqaat_request error:', error);
        alert(lang === 'en' ? `Failed to respond to Miqaat request: ${error.message}` : `فشل إرسال الرد على طلب الميقات: ${error.message}`);
        return;
      }

      if (data) {
        const saved = mapMiqaatRequestFromDb(data);
        setMiqaatRequests(prev => prev.map(r => r.id === saved.id ? saved : r));
      }
    } catch (err) {
      console.error('Error in handleRespondMiqaatRequest:', err);
    }
  };

  // Keep currentUser state in sync with the master users list (important for real-time Sharaf updates!)
  useEffect(() => {
    if (currentUser) {
      const matchInMaster = users.find(u => u.itsNumber === currentUser.itsNumber);
      if (matchInMaster && JSON.stringify(matchInMaster) !== JSON.stringify(currentUser)) {
        setCurrentUser(matchInMaster);
        localStorage.setItem('al_musawareen_session', JSON.stringify(matchInMaster));
      }
    }
  }, [users, currentUser]);

  if (!authInitialized || (authenticatedUserId && !profileReady)) {
    return (
      <div className="min-h-screen bg-editorial-bg flex flex-col items-center justify-center gap-4 text-[#5C130F]">
        <Logo variant="primary" className="h-14" />
        <Clock className="w-8 h-8 animate-pulse text-[#BA8332]" />
        <p className="font-sans text-sm">{lang === 'en' ? 'Restoring your session…' : 'جارٍ استعادة جلستك…'}</p>
      </div>
    );
  }

  const isPortalView = activeView === 'admin' || activeView === 'submit' || activeView === 'sharaf';
  const isProfileOpen = isPortalView && authenticatedUserId !== null && profileEditorUserId === authenticatedUserId;

  const openProfile = () => {
    if (!authenticatedUserId) return;
    setProfileEditorUserId(authenticatedUserId);
    window.scrollTo({ top: 0, behavior: 'instant' });
  };

  const closeProfile = () => {
    setProfileEditorUserId(null);
    window.scrollTo({ top: 0, behavior: 'instant' });
  };

  return (
    <div className="min-h-screen bg-editorial-bg text-editorial-ink flex flex-col font-sans transition-all duration-300 ltr" dir="ltr">
      
      {/* Universal Navigation bar */}
      <Navbar
        currentUser={currentUser}
        onLogout={handleLogout}
        lang={lang}
        setLang={setLang}
        activeView={activeView}
        setActiveView={view => {
          setProfileEditorUserId(null);
          setActiveView(view);
        }}
        isSafarModeEnabled={safarModeStatus === 'active'}
        notifications={notifications}
        onMarkNotificationRead={handleMarkNotificationRead}
      />

      {/* Primary content area rendering views dynamically */}
      <main className="flex-grow">
        {activeView === 'public' && (
          <PublicPortal
            lang={lang}
            isSignedIn={Boolean(currentUser || authenticatedUserId)}
            onJoinClick={() => setActiveView('register')}
            onLoginClick={() => setActiveView('login')}
          />
        )}

        {activeView === 'login' && (
          <LoginPortal
            lang={lang}
            onLoginSuccess={handleLoginSuccess}
            onNavigateRegister={() => setActiveView('register')}
            onNavigateForgotPassword={() => setActiveView('forgotPassword')}
          />
        )}

        {isProfileOpen && currentUser && (
          <MemberProfilePage
            key={authenticatedUserId}
            lang={lang}
            member={currentUser}
            onBackToPortal={closeProfile}
            onSave={handleSaveMemberProfile}
            onPhotoUploaded={url => handleUpdateAvatar(currentUser.itsNumber, url)}
            onMobileVerified={mobile => applyMemberProfileUpdate(currentUser.itsNumber, { mobile })}
            canRecoverEmail={canRecoverEmail && currentUser.status === 'approved'}
            onEmailRecovered={(email, its) => applyMemberProfileUpdate(its, { email })}
          />
        )}

        {activeView === 'forgotPassword' && (
          <ForgotPasswordPortal
            lang={lang}
            onNavigateLogin={() => setActiveView('login')}
            onNavigateHome={() => setActiveView('public')}
          />
        )}

        {activeView === 'resetPassword' && (
          <ResetPasswordPortal
            lang={lang}
            onResetSuccess={() => {
              cleanAuthUrlParams();
              setActiveView('login');
            }}
            onNavigateLogin={() => {
              cleanAuthUrlParams();
              setActiveView('login');
            }}
          />
        )}

        {activeView === 'register' && (
          <RegistrationPortal
            lang={lang}
            onRegisterSuccess={handleRegisterOnboard}
            onNavigateLogin={() => setActiveView('login')}
          />
        )}

        {activeView === 'pendingApproval' && (
          <div className="min-h-screen bg-editorial-bg py-16 px-4 flex items-center justify-center font-sans">
            <div className="w-full max-w-lg editorial-card p-8 sm:p-10 space-y-6 text-center animate-fadeIn">
              <div className="flex flex-col items-center">
                <Logo variant="primary" className="h-14 mb-4" />
                <div className="w-16 h-16 rounded-full bg-[#BA8332]/15 border-2 border-[#BA8332] flex items-center justify-center text-[#BA8332] my-2">
                  <Clock className="w-8 h-8 animate-pulse" />
                </div>
                <h2 className="font-serif text-2xl sm:text-3xl font-semibold text-[#5C130F] mt-3">
                  Registration Awaiting Approval
                </h2>
                <p className="font-sans text-xs text-[#BA8332] font-semibold mt-1">
                  Registration Status
                </p>
              </div>

              <div className="bg-[#FDFAF3] border border-[#5C130F]/20 p-5 rounded-none space-y-3 text-left rtl:text-right font-sans text-xs text-[#3A1A14]/85 leading-relaxed">
                <p className="font-serif italic text-sm text-[#5C130F] font-semibold text-center">
                  "Your registration is currently under review."
                </p>
                <p className="text-center text-xs">
                  You will be able to sign in once your registration has been approved by Al Musawareen.
                </p>
                {registrationPhotoNotice ? <p className="text-center text-xs">{registrationPhotoNotice}</p> : null}
              </div>

              <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-4 border-t border-[#5C130F]/15">
                <button
                  type="button"
                  onClick={() => setActiveView('login')}
                  className="w-full sm:w-auto px-6 py-3 bg-[#BA8332] hover:bg-[#a06e28] text-white font-sans text-xs font-semibold transition-colors cursor-pointer"
                >
                  Return to Sign In
                </button>
                <button
                  type="button"
                  onClick={() => setActiveView('public')}
                  className="w-full sm:w-auto px-6 py-3 bg-white/40 hover:bg-[#5C130F]/10 text-[#5C130F] font-sans text-xs font-semibold transition-colors border border-[#5C130F]/30 cursor-pointer"
                >
                  Back to Home
                </button>
              </div>
            </div>
          </div>
        )}

        {activeView === 'accountRejected' && (
          <div className="min-h-screen bg-editorial-bg py-16 px-4 flex items-center justify-center font-sans">
            <div className="w-full max-w-lg editorial-card p-8 sm:p-10 space-y-6 text-center animate-fadeIn">
              <div className="flex flex-col items-center">
                <Logo variant="primary" className="h-14 mb-4" />
                <div className="w-16 h-16 rounded-full bg-red-100 border-2 border-red-700 flex items-center justify-center text-red-700 my-2">
                  <ShieldAlert className="w-8 h-8" />
                </div>
                <h2 className="font-serif text-2xl sm:text-3xl font-semibold text-red-900 mt-3">
                  Registration Not Approved
                </h2>
                <p className="font-sans text-xs text-red-700 font-semibold mt-1">
                  Registration Status
                </p>
              </div>

              <div className="bg-[#FDFAF3] border border-red-200 p-5 rounded-none space-y-3 text-center font-sans text-xs text-[#3A1A14]/85 leading-relaxed">
                <p className="font-serif italic text-sm text-red-900 font-semibold">
                  "Your registration was not approved."
                </p>
                <p className="text-xs">
                  Please contact Al Musawareen if you need assistance.
                </p>
              </div>

              <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-4 border-t border-[#5C130F]/15">
                <button
                  type="button"
                  onClick={() => setActiveView('public')}
                  className="w-full sm:w-auto px-6 py-3 bg-[#5C130F] hover:bg-[#3A1A14] text-white font-sans text-xs font-semibold transition-colors cursor-pointer"
                >
                  Back to Home
                </button>
              </div>
            </div>
          </div>
        )}

        {isPortalView && (
          <div hidden={isProfileOpen}>
            {activeView === 'admin' && currentUser?.role === 'admin' && (
              <AdminDashboard
                lang={lang}
                currentUser={currentUser}
                users={users}
                membersLoadState={membersLoadState}
                membersLoadError={membersLoadError}
                onRetryMembers={() => setMembersRetry(retry => retry + 1)}
                assignments={assignments}
                submissions={submissions}
                miqaats={miqaats}
                zones={zones}
                topics={topics}
                dataDumps={dataDumps}
                miqaatRequests={miqaatRequests}
                onUpdateDataDump={handleUpdateDataDump}
                onSaveShotReport={handleSubmitReport}
                onApproveUser={handleApproveUser}
                onRejectUser={handleRejectUser}
                onUpdateUserPermissions={handleUpdateUserPermissions}
                onUpdateAvatar={handleUpdateAvatar}
                onEditProfile={openProfile}
                onAddAssignment={handleAddAssignment}
                onUpdateAssignment={handleUpdateAssignment}
                onDeleteAssignment={handleDeleteAssignment}
                onReassignSlot={handleReassignSlot}
                onGradeSubmission={handleGradeSubmission}
                onAllocateSharaf={handleAllocateSharaf}
                safarModeStatus={safarModeStatus}
                onRetrySafarMode={() => setSafarModeRetry(retry => retry + 1)}
                onToggleSafarMode={handleToggleSafarMode}
                sharafEvents={sharafEvents}
                sharafAllocations={sharafAllocations}
                onAddSharafAllocation={handleAddSharafAllocation}
                onRemoveSharafAllocation={handleRemoveSharafAllocation}
                onBulkAssignSharaf={handleBulkAssignSharaf}
                onCreateCustomEvent={handleCreateCustomEvent}
                onDeleteCustomEvent={handleDeleteCustomEvent}
                onAddMiqaat={handleAddMiqaat}
                onAddZone={handleAddZone}
                onBulkAddZones={handleBulkAddZones}
                onAddTopic={handleAddTopic}
                onBulkAddTopics={handleBulkAddTopics}
                onAddMiqaatRequest={handleAddMiqaatRequest}
                onRespondMiqaatRequest={handleRespondMiqaatRequest}
                onSaveRatingOverride={handleSaveRatingOverride}
              />
            )}

            {(activeView === 'submit' || activeView === 'sharaf') && currentUser && currentUser.role !== 'admin' && (
              <SubmissionPortal
                lang={lang}
                currentUser={currentUser}
                users={users}
                membersLoadState={membersLoadState}
                membersLoadError={membersLoadError}
                onRetryMembers={() => setMembersRetry(retry => retry + 1)}
                assignments={assignments}
                submissions={submissions}
                zones={zones}
                topics={topics}
                miqaats={miqaats}
                dataDumps={dataDumps}
                miqaatRequests={miqaatRequests}
                onUpdateDataDump={handleUpdateDataDump}
                onSubmitReport={handleSubmitReport}
                onRespondAssignment={handleRespondAssignment}
                onAddAssignment={handleAddAssignment}
                onUpdateAssignment={handleUpdateAssignment}
                onUpdateAvatar={handleUpdateAvatar}
                onEditProfile={openProfile}
                onAddMiqaat={handleAddMiqaat}
                onAddZone={handleAddZone}
                onBulkAddZones={handleBulkAddZones}
                onAddTopic={handleAddTopic}
                onBulkAddTopics={handleBulkAddTopics}
                onGradeSubmission={handleGradeSubmission}
                onAddMiqaatRequest={handleAddMiqaatRequest}
                onRespondMiqaatRequest={handleRespondMiqaatRequest}
                onSaveRatingOverride={handleSaveRatingOverride}
                safarModeStatus={safarModeStatus}
                onRetrySafarMode={() => setSafarModeRetry(retry => retry + 1)}
                sharafAllocations={sharafAllocations}
                initialTab={activeView === 'sharaf' ? 'sharaf' : 'assigned'}
              />
            )}
          </div>
        )}
      </main>

    </div>
  );
}
