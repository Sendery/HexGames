import React from 'react';
import {
  Upload,
  Package,
  ScrollText,
  Tag,
  BookMarked,
  Link2,
  IndentIncrease,
  IndentDecrease,
  Swords,
  Sparkles,
  FileJson,
  Image as ImageIcon,
  Download,
  ArrowLeft,
  ExternalLink,
  Save,
  Trash2,
  X,
  Pencil,
  Plus,
  Minus,
  Crosshair,
  Eye,
  EyeOff,
  Layers,
  Keyboard,
  Bot,
  CloudCheck,
  CloudAlert,
  BookOpen,
  Hand,
  MousePointer2,
  Ruler,
  Undo2,
  Redo2,
  Search,
  Grid3X3,
  Hash,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Dice5,
  FileText,
  Map as MapIcon,
  RotateCcw,
  Play,
  Pause,
  CalendarClock,
  GitBranch,
  AlertTriangle,
  CheckCircle2,
  Clock,
  SlidersHorizontal,
  Flag,
  Table2,
  Users,
  MessageSquare,
  Volume2,
  Film,
  Mic,
  Square,
  ArrowUp,
  ArrowDown,
  SkipBack,
  SkipForward,
  Globe,
  Copy,
  LogOut,
  Crown,
  Workflow,
  KeyRound,
} from 'lucide-react';

export const LogoIcon: React.FC<{ className?: string }> = ({ className = 'w-7 h-7 text-sky-400' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path
      d="M12 2L4 6.5V15.5L12 20L20 15.5V6.5L12 2Z"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinejoin="round"
    />
    <path
      d="M4 6.5L12 11L20 6.5"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinejoin="round"
    />
    <path d="M12 20V11" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
  </svg>
);

export const UploadIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <Upload className={className} />
);
export const SparklesIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <Sparkles className={className} />
);
export const FileJsonIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <FileJson className={className} />
);
export const FileImageIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <ImageIcon className={className} />
);
export const DownloadIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <Download className={className} />
);
export const BackIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <ArrowLeft className={className} />
);
export const ExportIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <ExternalLink className={className} />
);
export const SaveIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <Save className={className} />
);
export const DeleteIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <Trash2 className={className} />
);
export const CloseIcon: React.FC<{ className?: string }> = ({ className = 'w-5 h-5' }) => (
  <X className={className} />
);
export const EditIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <Pencil className={className} />
);
export const AddIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <Plus className={className} />
);
export const MinusIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <Minus className={className} />
);
export const CrosshairsIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <Crosshair className={className} />
);
export const EyeIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <Eye className={className} />
);
export const EyeOffIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <EyeOff className={className} />
);
export const ShapesIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <Layers className={className} />
);
export const HandIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <Hand className={className} />
);
export const PointerIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <MousePointer2 className={className} />
);
export const RulerIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <Ruler className={className} />
);
export const UndoIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <Undo2 className={className} />
);
export const RedoIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <Redo2 className={className} />
);
export const SearchIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <Search className={className} />
);
export const GridIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <Grid3X3 className={className} />
);
export const HashIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <Hash className={className} />
);
export const ChevronDownIcon: React.FC<{ className?: string }> = ({ className = 'w-3.5 h-3.5' }) => (
  <ChevronDown className={className} />
);
export const ChevronLeftIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <ChevronLeft className={className} />
);
export const ChevronRightIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <ChevronRight className={className} />
);
export const DiceIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <Dice5 className={className} />
);
export const FileTextIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <FileText className={className} />
);
export const MapPinIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <MapIcon className={className} />
);
export const ResetIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <RotateCcw className={className} />
);
export const PlayIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <Play className={className} />
);
export const PauseIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <Pause className={className} />
);
export const CalendarClockIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <CalendarClock className={className} />
);
export const GitBranchIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <GitBranch className={className} />
);
export const AlertTriangleIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <AlertTriangle className={className} />
);
export const CheckCircleIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <CheckCircle2 className={className} />
);
export const ClockIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <Clock className={className} />
);
export const SlidersIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <SlidersHorizontal className={className} />
);
export const FlagIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <Flag className={className} />
);
export const TableIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <Table2 className={className} />
);
export const UsersIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <Users className={className} />
);
export const MessageSquareIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <MessageSquare className={className} />
);
export const Volume2Icon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <Volume2 className={className} />
);
export const FilmIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <Film className={className} />
);
export const MicIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <Mic className={className} />
);
export const SquareIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <Square className={className} />
);
export const ArrowUpIcon: React.FC<{ className?: string }> = ({ className = 'w-3.5 h-3.5' }) => (
  <ArrowUp className={className} />
);
export const ArrowDownIcon: React.FC<{ className?: string }> = ({ className = 'w-3.5 h-3.5' }) => (
  <ArrowDown className={className} />
);
export const SkipBackIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <SkipBack className={className} />
);
export const SkipForwardIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <SkipForward className={className} />
);
export const LayersIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <Layers className={className} />
);
export const KeyboardIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <Keyboard className={className} />
);
export const BotIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <Bot className={className} />
);
export const SavedIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <CloudCheck className={className} />
);
export const SaveErrorIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <CloudAlert className={className} />
);
export const MapWorkspaceIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <MapIcon className={className} />
);
export const BookOpenIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <BookOpen className={className} />
);

export const GlobeIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => <Globe className={className} />;
export const CopyIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => <Copy className={className} />;
export const LogOutIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => <LogOut className={className} />;
export const CrownIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => <Crown className={className} />;
export const WorkflowIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => <Workflow className={className} />;
export const KeyIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => <KeyRound className={className} />;

export const PackageIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => <Package className={className} />;
export const ScrollIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => <ScrollText className={className} />;
export const TagIcon: React.FC<{ className?: string }> = ({ className = 'w-3.5 h-3.5' }) => <Tag className={className} />;
export const BookMarkedIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => <BookMarked className={className} />;
export const LinkIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => <Link2 className={className} />;
export const IndentIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => <IndentIncrease className={className} />;
export const OutdentIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => <IndentDecrease className={className} />;
export const SwordsIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => <Swords className={className} />;
