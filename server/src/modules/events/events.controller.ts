import { Request, Response, NextFunction } from 'express';
import {
  cancelEventSchema,
  createEventSchema,
  emptyStrictBodySchema,
  listEventsQuerySchema,
  updateEventSchema
} from './events.schemas.js';
import { eventsService } from './events.service.js';

export class EventsController {
  async getEvents(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const filters = listEventsQuerySchema.parse(req.query);
      const events = await eventsService.getUpcomingEvents(filters);
      res.status(200).json({ events });
    } catch (err) {
      next(err);
    }
  }

  async getEventById(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await eventsService.getEventById(req.params.id, req.user);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  }

  async createEvent(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const input = createEventSchema.parse(req.body);
      const organizerId = req.user!.id;
      const event = await eventsService.createEvent(organizerId, input);
      res.status(201).json({ event });
    } catch (err) {
      next(err);
    }
  }

  async publishEvent(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      emptyStrictBodySchema.parse(req.body ?? {});
      const event = await eventsService.publishEvent(req.params.id, req.user!.id);
      res.status(200).json({ event });
    } catch (err) {
      next(err);
    }
  }

  async deleteEvent(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      emptyStrictBodySchema.parse(req.body ?? {});
      await eventsService.deleteEvent(req.params.id, req.user!.id);
      res.status(204).send();
    } catch (err) {
      next(err);
    }
  }

  async updateEvent(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const patch = updateEventSchema.parse(req.body ?? {});
      const event = await eventsService.updateEvent(req.params.id, req.user!.id, patch);
      res.status(200).json({ event });
    } catch (err) {
      next(err);
    }
  }

  async cancelEvent(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { reason } = cancelEventSchema.parse(req.body ?? {});
      const result = await eventsService.cancelEvent(req.params.id, req.user!.id, reason);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  }

  async getOrganizerEvents(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const organizerId = req.user!.id;
      const events = await eventsService.getOrganizerEvents(organizerId);
      res.status(200).json({ events });
    } catch (err) {
      next(err);
    }
  }

  async getEventRoster(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const eventId = req.params.id;
      const organizerId = req.user!.id;
      const roster = await eventsService.getEventRoster(eventId, organizerId);
      res.status(200).json(roster);
    } catch (err) {
      next(err);
    }
  }

  async getEventSummary(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await eventsService.getEventSummary(req.params.id, req.user!.id);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  }

  async getOrganizerDashboard(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await eventsService.getOrganizerDashboard(req.user!.id);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  }
}

export const eventsController = new EventsController();
